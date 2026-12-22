//! Windows only: letting the folders above a watched folder be renamed or moved (FILE-6.7).
//!
//! Windows refuses to rename a folder while a handle is open on a folder inside it, and watching a folder takes one.
//! An opportunistic lock on the watched folder (`FSCTL_REQUEST_OPLOCK`, read and handle) makes Windows wait instead:
//! it says that the lock is breaking, and the rename goes on once every handle on the folder is closed. So each
//! folder watched has a [`FolderLock`] beside its watcher, which has the watching stopped, closes its own handle, and
//! has the watching start again once the rename has had time to finish.
//!
//! A change to the folder's contents ends the lock too, without waiting for anything. It's then answered and taken
//! again, and the watching goes on as it was.

use crate::folder::POLL_EVERY;
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;
use std::sync::{Arc, mpsc};
use std::time::Duration;
use windows_sys::Win32::Foundation::{ERROR_IO_PENDING, ERROR_OPLOCK_NOT_GRANTED, HANDLE, WAIT_OBJECT_0};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OVERLAPPED, FILE_LIST_DIRECTORY, FILE_SHARE_DELETE, FILE_SHARE_READ,
    FILE_SHARE_WRITE,
};
use windows_sys::Win32::System::IO::{CancelIoEx, DeviceIoControl, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::Ioctl::{
    FSCTL_REQUEST_OPLOCK, OPLOCK_LEVEL_CACHE_HANDLE, OPLOCK_LEVEL_CACHE_READ, REQUEST_OPLOCK_CURRENT_VERSION,
    REQUEST_OPLOCK_INPUT_BUFFER, REQUEST_OPLOCK_INPUT_FLAG_ACK, REQUEST_OPLOCK_INPUT_FLAG_REQUEST,
    REQUEST_OPLOCK_OUTPUT_BUFFER, REQUEST_OPLOCK_OUTPUT_FLAG_ACK_REQUIRED,
};
use windows_sys::Win32::System::Threading::{
    CreateEventW, INFINITE, SetEvent, WaitForMultipleObjects, WaitForSingleObject,
};

/// How long a rename is given to finish before the watching starts again. One that takes longer breaks the new lock
/// too, so it's only let through again.
const REST: Duration = Duration::from_millis(200);

/// A lock on a folder, held on a thread of its own until this is dropped or a rename breaks it.
pub struct FolderLock {
    stop: Arc<Event>,
}

impl FolderLock {
    /// Takes the lock on `folder`, before the folder is watched, so a rename never finds it watched without one. When
    /// the folder, or one above it, is about to be renamed, moved or deleted, `let_go` is called, which must close
    /// every other handle Arkdo has on it, and then, once that has had time to finish, `again`. Fails where the
    /// system has no such locks, as on a network share.
    pub fn new(
        folder: &Path,
        let_go: impl FnOnce() + Send + 'static,
        again: impl FnOnce() + Send + 'static,
    ) -> io::Result<FolderLock> {
        let handle = OpenOptions::new()
            .access_mode(FILE_LIST_DIRECTORY)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED)
            .open(folder)?;
        let stop = Arc::new(Event::new()?);
        let stopped = stop.clone();
        let broken = Event::new()?;
        let (sender, taken) = mpsc::channel();
        std::thread::Builder::new()
            .name("folder lock".to_string())
            .spawn(move || {
                if let Some(handle) = hold(handle, &broken, &stopped, &sender) {
                    let_go();
                    // This is what the rename waits for.
                    drop(handle);
                    std::thread::sleep(REST);
                    again();
                }
            })?;
        taken
            .recv()
            .unwrap_or_else(|_| Err(io::Error::other("the lock's thread ended")))?;
        Ok(FolderLock { stop })
    }
}

impl Drop for FolderLock {
    /// Lets the lock go without waiting, since the lock's own `let_go` may be what drops it.
    fn drop(&mut self) {
        self.stop.set();
    }
}

/// Holds the lock on the folder open as `handle`, taking it again each time a change to the folder's contents ends
/// it. Says on `taken` how taking it first went. Gives the handle back if the folder must be let go: a rename is
/// waiting for its handles, or the lock was lost. Otherwise the lock was stopped, or never taken, and the handle is
/// closed. It's never kept after that, since a broken lock that's neither answered nor closed leaves the next rename
/// waiting for ever.
fn hold(handle: File, broken: &Event, stop: &Event, taken: &mpsc::Sender<io::Result<()>>) -> Option<File> {
    let file = handle.as_raw_handle() as HANDLE;
    let mut held = false;
    loop {
        let mut request = Request::new(broken);
        // SAFETY: `request` is neither moved nor dropped before it has ended, which is waited for below.
        let asked = unsafe {
            request.send(
                file,
                OPLOCK_LEVEL_CACHE_READ | OPLOCK_LEVEL_CACHE_HANDLE,
                REQUEST_OPLOCK_INPUT_FLAG_REQUEST,
            )
        };
        // A lock that's taken leaves its request waiting until it breaks.
        if let Err(error) = asked {
            match error.raw_os_error().map(|code| code as u32) {
                Some(ERROR_IO_PENDING) => {}
                // Something has the folder in a way that rules a lock out just now.
                Some(ERROR_OPLOCK_NOT_GRANTED) => {
                    let _ = taken.send(Ok(()));
                    if stop.is_set_within(POLL_EVERY) {
                        return None;
                    }
                    continue;
                }
                _ => {
                    let _ = taken.send(Err(error));
                    return held.then_some(handle);
                }
            }
        }
        held = true;
        let _ = taken.send(Ok(()));
        // Stopped first: with both set, the first counts, and a lock that's stopped has nothing to let go any more.
        let events = [stop.raw(), broken.raw()];
        // SAFETY: both events are open for as long as they're borrowed.
        let stopped = unsafe { WaitForMultipleObjects(2, events.as_ptr(), 0, INFINITE) } == WAIT_OBJECT_0;
        if stopped {
            // Closing the handle ends the lock and its request. Were the request cancelled first, a rename could find
            // the folder open with no lock to wait for, and fail.
            drop(handle);
            broken.wait();
            return None;
        }
        let mut length = 0;
        // SAFETY: the request was made with this handle, and has ended.
        let ended = unsafe { GetOverlappedResult(file, &request.overlapped, &mut length, 1) } != 0;
        // A rename or delete takes the lock's handle half and leaves its read half. A change to the folder's contents
        // takes both.
        if !ended || request.output.NewOplockLevel & OPLOCK_LEVEL_CACHE_READ != 0 {
            return Some(handle);
        }
        // The change itself waits for nothing, but Windows wants an answer before the lock can be taken again.
        if request.output.Flags & REQUEST_OPLOCK_OUTPUT_FLAG_ACK_REQUIRED != 0 {
            let mut answer = Request::new(broken);
            // SAFETY: an answer that gives up the lock ends at once. Should it not, it's cancelled and waited for.
            unsafe {
                if let Err(error) = answer.send(file, 0, REQUEST_OPLOCK_INPUT_FLAG_ACK) {
                    if error.raw_os_error().map(|code| code as u32) == Some(ERROR_IO_PENDING) {
                        CancelIoEx(file, &answer.overlapped);
                        GetOverlappedResult(file, &answer.overlapped, &mut length, 1);
                    }
                    return Some(handle);
                }
            }
        }
    }
}

/// A request about a lock, with the memory the system uses until it ends.
struct Request {
    input: REQUEST_OPLOCK_INPUT_BUFFER,
    output: REQUEST_OPLOCK_OUTPUT_BUFFER,
    overlapped: OVERLAPPED,
}

impl Request {
    /// A request that sets `ended` when it ends.
    fn new(ended: &Event) -> Request {
        Request {
            input: REQUEST_OPLOCK_INPUT_BUFFER {
                StructureVersion: REQUEST_OPLOCK_CURRENT_VERSION as u16,
                StructureLength: size_of::<REQUEST_OPLOCK_INPUT_BUFFER>() as u16,
                ..Default::default()
            },
            output: REQUEST_OPLOCK_OUTPUT_BUFFER {
                StructureVersion: REQUEST_OPLOCK_CURRENT_VERSION as u16,
                StructureLength: size_of::<REQUEST_OPLOCK_OUTPUT_BUFFER>() as u16,
                ..Default::default()
            },
            overlapped: OVERLAPPED {
                hEvent: ended.raw(),
                ..Default::default()
            },
        }
    }

    /// Sends the request. One still waiting is the error `ERROR_IO_PENDING`.
    ///
    /// # Safety
    ///
    /// `file` must be open, and a request still waiting must neither move nor be dropped until it has ended.
    unsafe fn send(&mut self, file: HANDLE, level: u32, flags: u32) -> io::Result<()> {
        self.input.RequestedOplockLevel = level;
        self.input.Flags = flags;
        // SAFETY: the buffers have the sizes given, and the caller keeps them for as long as the system uses them.
        let done = unsafe {
            DeviceIoControl(
                file,
                FSCTL_REQUEST_OPLOCK,
                (&raw const self.input).cast(),
                size_of_val(&self.input) as u32,
                (&raw mut self.output).cast(),
                size_of_val(&self.output) as u32,
                std::ptr::null_mut(),
                &mut self.overlapped,
            )
        };
        if done == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

/// A Windows event, which stays set until a request it's given to resets it.
struct Event(OwnedHandle);

impl Event {
    fn new() -> io::Result<Event> {
        // SAFETY: no pointer is passed but nulls, which ask for the defaults, and the handle is this one's own.
        unsafe {
            let event = CreateEventW(std::ptr::null(), 1, 0, std::ptr::null());
            if event.is_null() {
                return Err(io::Error::last_os_error());
            }
            Ok(Event(OwnedHandle::from_raw_handle(event)))
        }
    }

    fn raw(&self) -> HANDLE {
        self.0.as_raw_handle()
    }

    fn set(&self) {
        // SAFETY: the event is open for as long as it's borrowed.
        unsafe { SetEvent(self.raw()) };
    }

    fn wait(&self) {
        // SAFETY: the event is open for as long as it's borrowed.
        unsafe { WaitForSingleObject(self.raw(), INFINITE) };
    }

    fn is_set_within(&self, wait: Duration) -> bool {
        // SAFETY: the event is open for as long as it's borrowed.
        unsafe { WaitForSingleObject(self.raw(), wait.as_millis() as u32) == WAIT_OBJECT_0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};

    const WAIT: Duration = Duration::from_secs(5);

    /// Renames a folder, failing rather than hanging if nothing lets it through.
    fn rename(from: &Path, to: &Path) {
        let (from, to) = (from.to_path_buf(), to.to_path_buf());
        let (sender, renamed) = channel();
        std::thread::spawn(move || sender.send(fs::rename(from, to)));
        renamed
            .recv_timeout(WAIT)
            .expect("the rename isn't left waiting")
            .expect("rename");
    }

    /// A lock on `folder`, and what's told when it's let go and when the folder can be watched again.
    fn locked(folder: &Path) -> (FolderLock, Receiver<&'static str>) {
        let (sender, told) = channel();
        let again = sender.clone();
        let lock = FolderLock::new(
            folder,
            move || {
                let _ = sender.send("let go");
            },
            move || {
                let _ = again.send("again");
            },
        )
        .expect("a lock on a local folder");
        (lock, told)
    }

    #[test]
    fn file_6_7_changes_to_the_contents_leave_the_lock_and_a_rename_above_lets_it_go() {
        let dir = tempfile::tempdir().expect("dir");
        let folder = dir.path().join("above").join("folder");
        fs::create_dir_all(&folder).expect("create");
        let (_lock, told) = locked(&folder);
        for text in ["one", "two, longer"] {
            fs::write(folder.join("a.md"), text).expect("write");
            assert!(
                told.recv_timeout(Duration::from_millis(500)).is_err(),
                "nothing is let go"
            );
        }
        fs::remove_file(folder.join("a.md")).expect("delete");
        assert!(
            told.recv_timeout(Duration::from_millis(500)).is_err(),
            "nothing is let go"
        );
        rename(&dir.path().join("above"), &dir.path().join("moved"));
        assert_eq!(told.recv_timeout(WAIT), Ok("let go"));
        assert_eq!(told.recv_timeout(WAIT), Ok("again"));
    }

    #[test]
    fn file_6_7_several_locks_on_one_folder_all_let_it_go() {
        let dir = tempfile::tempdir().expect("dir");
        let folder = dir.path().join("above").join("folder");
        fs::create_dir_all(&folder).expect("create");
        // As for several documents in it, and for the open folder.
        let locks = [locked(&folder), locked(&folder), locked(&folder)];
        fs::write(folder.join("a.md"), "one").expect("write");
        rename(&dir.path().join("above"), &dir.path().join("moved"));
        for (_lock, told) in &locks {
            assert_eq!(told.recv_timeout(WAIT), Ok("let go"));
            assert_eq!(told.recv_timeout(WAIT), Ok("again"));
        }
    }

    #[test]
    fn file_6_7_a_lock_the_system_refuses_says_so_and_calls_nothing() {
        let dir = tempfile::tempdir().expect("dir");
        let (sender, told) = channel::<&'static str>();
        let again = sender.clone();
        let lock = FolderLock::new(
            &dir.path().join("missing"),
            move || {
                let _ = sender.send("let go");
            },
            move || {
                let _ = again.send("again");
            },
        );
        assert!(lock.is_err());
        assert_eq!(told.recv_timeout(WAIT), Err(mpsc::RecvTimeoutError::Disconnected));
    }

    #[test]
    fn file_6_7_a_lock_dropped_lets_the_folder_go_and_says_nothing() {
        let dir = tempfile::tempdir().expect("dir");
        let folder = dir.path().join("above").join("folder");
        fs::create_dir_all(&folder).expect("create");
        let (lock, told) = locked(&folder);
        drop(lock);
        // The channel closes once the lock's thread has ended, and its handle with it.
        assert_eq!(told.recv_timeout(WAIT), Err(mpsc::RecvTimeoutError::Disconnected));
        rename(&dir.path().join("above"), &dir.path().join("moved"));
    }
}
