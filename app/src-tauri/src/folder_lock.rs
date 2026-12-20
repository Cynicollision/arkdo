//! Windows only: letting the folders above a watched folder be renamed or moved (FILE-6.7).
//!
//! Windows refuses to rename a folder while a handle is open on a folder inside it, and watching a folder takes one.
//! An opportunistic lock on the watched folder (`FSCTL_REQUEST_OPLOCK`, read and handle) makes Windows wait instead:
//! it says that the lock is breaking, and the rename goes on once every handle on the folder is closed. So each
//! folder watched has a [`FolderLock`] beside its watcher, which has the watching stopped, closes its own handle, and
//! has the watching start again once the rename has had time to finish.
//!
//! A change to the folder's contents ends the lock too, without waiting for anything. It's then taken again, and the
//! watching goes on as it was.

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
    REQUEST_OPLOCK_INPUT_BUFFER, REQUEST_OPLOCK_INPUT_FLAG_REQUEST, REQUEST_OPLOCK_OUTPUT_BUFFER,
    REQUEST_OPLOCK_OUTPUT_FLAG_ACK_REQUIRED,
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
                if hold(&handle, &broken, &stopped, &sender) {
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
/// it. Says on `taken` how taking it first went. Gives whether a rename is waiting for the folder's handles, or
/// nothing is and the lock was stopped or can't be taken any more.
fn hold(handle: &File, broken: &Event, stop: &Event, taken: &mpsc::Sender<io::Result<()>>) -> bool {
    let file = handle.as_raw_handle() as HANDLE;
    let input = REQUEST_OPLOCK_INPUT_BUFFER {
        StructureVersion: REQUEST_OPLOCK_CURRENT_VERSION as u16,
        StructureLength: size_of::<REQUEST_OPLOCK_INPUT_BUFFER>() as u16,
        RequestedOplockLevel: OPLOCK_LEVEL_CACHE_READ | OPLOCK_LEVEL_CACHE_HANDLE,
        Flags: REQUEST_OPLOCK_INPUT_FLAG_REQUEST,
    };
    loop {
        let mut output = REQUEST_OPLOCK_OUTPUT_BUFFER {
            StructureVersion: REQUEST_OPLOCK_CURRENT_VERSION as u16,
            StructureLength: size_of::<REQUEST_OPLOCK_OUTPUT_BUFFER>() as u16,
            ..Default::default()
        };
        let mut overlapped = OVERLAPPED {
            hEvent: broken.raw(),
            ..Default::default()
        };
        // SAFETY: the buffers have the sizes given, and they and `overlapped` outlive the request, which has ended by
        // the end of this turn of the loop: it's waited for below, after being cancelled if need be.
        let done = unsafe {
            DeviceIoControl(
                file,
                FSCTL_REQUEST_OPLOCK,
                (&raw const input).cast(),
                size_of_val(&input) as u32,
                (&raw mut output).cast(),
                size_of_val(&output) as u32,
                std::ptr::null_mut(),
                &mut overlapped,
            )
        };
        // A lock that's taken leaves its request waiting until it breaks.
        if done == 0 {
            let error = io::Error::last_os_error();
            match error.raw_os_error().map(|code| code as u32) {
                Some(ERROR_IO_PENDING) => {}
                // Something has the folder in a way that rules a lock out just now.
                Some(ERROR_OPLOCK_NOT_GRANTED) => {
                    let _ = taken.send(Ok(()));
                    if stop.is_set_within(POLL_EVERY) {
                        return false;
                    }
                    continue;
                }
                _ => {
                    {
                        use std::io::Write;
                        let _ = writeln!(io::stderr(), "LOCK refused: {error}");
                    }
                    let _ = taken.send(Err(error));
                    return false;
                }
            }
        }
        let _ = taken.send(Ok(()));
        let events = [broken.raw(), stop.raw()];
        // SAFETY: both events are open for as long as they're borrowed.
        let stopped = unsafe { WaitForMultipleObjects(2, events.as_ptr(), 0, INFINITE) } != WAIT_OBJECT_0;
        let mut length = 0;
        // SAFETY: the request was made with this handle and `overlapped`. Waiting for its result means that the
        // system is done with both buffers.
        let ended = unsafe {
            if stopped {
                CancelIoEx(file, &overlapped);
            }
            GetOverlappedResult(file, &overlapped, &mut length, 1) != 0
        };
        {
            use std::io::Write;
            let _ = writeln!(
                io::stderr(),
                "LOCK {:?} stopped={stopped} ended={ended} internal={:#x} old={} new={} flags={}",
                std::thread::current().id(),
                overlapped.Internal,
                output.OriginalOplockLevel,
                output.NewOplockLevel,
                output.Flags,
            );
        }
        // A rename leaves the lock's read half and takes its handle half. A change to the folder's contents takes both,
        // and can have the same flag though nothing waits on it. A lock broken just as it was stopped still has a
        // rename waiting for what else is open on the folder.
        if ended && output.Flags & REQUEST_OPLOCK_OUTPUT_FLAG_ACK_REQUIRED != 0 {
            return true;
        }
        if stopped || !ended {
            return false;
        }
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
        fs::rename(dir.path().join("above"), dir.path().join("moved")).expect("rename");
        assert_eq!(told.recv_timeout(WAIT), Ok("let go"));
        assert_eq!(told.recv_timeout(WAIT), Ok("again"));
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
        fs::rename(dir.path().join("above"), dir.path().join("moved")).expect("rename");
    }
}

#[cfg(test)]
mod probe {
    use super::*;
    use std::io::Write;

    #[test]
    fn probe() {
        let say = |text: &str| {
            let _ = writeln!(io::stderr(), "PROBE {text}");
        };
        for what in [
            "create",
            "write",
            "delete file",
            "make folder",
            "rename inside",
            "rename itself",
            "rename above",
            "remove itself",
        ] {
            let dir = tempfile::tempdir().expect("dir");
            let folder = dir.path().join("above").join("folder");
            std::fs::create_dir_all(&folder).expect("create");
            std::fs::write(folder.join("old.md"), "a").expect("write");
            if what == "remove itself" {
                std::fs::remove_file(folder.join("old.md")).expect("delete");
            }
            let lock = FolderLock::new(
                &folder,
                || {
                    let _ = writeln!(io::stderr(), "PROBE   let go");
                },
                || (),
            )
            .expect("lock");
            say(what);
            let result = match what {
                "create" => std::fs::write(folder.join("new.md"), "a"),
                "write" => std::fs::write(folder.join("old.md"), "abc"),
                "delete file" => std::fs::remove_file(folder.join("old.md")),
                "make folder" => std::fs::create_dir(folder.join("new")),
                "rename inside" => std::fs::rename(folder.join("old.md"), folder.join("x.md")),
                "rename itself" => std::fs::rename(&folder, dir.path().join("above").join("x")),
                "rename above" => std::fs::rename(dir.path().join("above"), dir.path().join("x")),
                _ => std::fs::remove_dir(&folder),
            };
            say(&format!("  {what}: {result:?}"));
            std::thread::sleep(Duration::from_millis(500));
            drop(lock);
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}
