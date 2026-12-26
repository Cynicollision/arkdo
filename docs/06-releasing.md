# Releasing

How a version of Arkdo gets onto [GitHub Releases](https://github.com/Cynicollision/arkdo/releases), and how to install it. A release carries the Windows installer, for x64, and the Mac's app, for Apple silicon.

Only releases are tagged, and **pushing a version tag publishes one**: `.github/workflows/release.yml` builds both from the tagged commit and puts the installer (`Arkdo_<version>_x64-setup.exe`) and the `.dmg` on a GitHub Release anyone can download. If either fails, nothing is published.

## Cutting a release

1. **Set the version** in `app/package.json`, `app/src-tauri/Cargo.toml`, `Cargo.lock` and `package-lock.json`, in a PR. A version with a suffix, such as `0.2.0-beta.1`, is a pre-release, which GitHub never shows as the latest. A Rust test fails if the first two files differ.
2. **Tag the commit** with `v` and the version, and push the tag. A release is tagged on `main`, once its PR is merged and CI's front end and Windows jobs have passed there. A pre-release can be tagged on a PR's branch once they've passed on its last commit, to try it before merging.

   ```sh
   git tag v0.2.0 <commit>
   git push origin v0.2.0
   ```

3. **Wait for the Release workflow.** It stops before building if CI's front end or Windows job hasn't passed on the commit, or if the tag isn't `v` and the version in both `app/package.json` and `app/src-tauri/Cargo.toml`. CI's Mac job doesn't have to have passed, since GitHub often has no Mac to run it on: the workflow runs the Rust checks on its own Mac before it builds. It also tries the installer it built, as CI does. If it stopped because CI was still running, or found no Mac, choose **Re-run failed jobs** on it.
4. **Edit the release's note** on GitHub, which starts as the list of PRs merged since the last release.
5. **Install it and try it**, as below.

If the workflow fails before it publishes, fix the cause in a PR, then delete the tag and push it again on the new commit. Once a release is published, don't move its tag: release the next version (`-beta.2`).

## Installing it on Windows

1. Download the `-setup.exe` and open it. SmartScreen says Windows protected your PC, since the installer isn't signed. Choose **More info**, then **Run anyway**.
2. Go through the installer. It installs for you alone, without admin rights, in `%LOCALAPPDATA%\Arkdo`, and adds Arkdo to the Start menu. To update, close Arkdo and run the new version's installer the same way. Settings, recents and the session are kept.
3. To make it the default for Markdown, right-click a `.md` file in File Explorer, choose **Open with → Choose another app**, pick Arkdo, then **Always**.

To uninstall it, use **Settings → Apps → Installed apps**. It keeps your settings unless you tick **Delete the application data**.

Where no app was ever chosen for `.md` and `.markdown`, Windows may take Arkdo once it's installed. It never replaces one you chose (APP-7.2).

## Installing it on the Mac

1. Download the `.dmg`, open it, and drag Arkdo to **Applications**. To update, quit Arkdo (⌘Q, since closing its window leaves it running) and replace it. Settings, recents and the session are kept.
2. Open Arkdo. macOS says it can't check it, since it isn't notarized. Choose **Done**.
3. In **System Settings → Privacy & Security**, scroll to the message about Arkdo, choose **Open Anyway**, and confirm. A new version may need this again.
4. To make it the default for Markdown, select a `.md` file in Finder, choose **File → Get Info**, pick Arkdo under **Open with**, then **Change All…**.

Arkdo only offers itself for `.md` and `.markdown` (APP-7.2). But on a Mac where no default was ever chosen for them, macOS uses the app that last opened one, which may be Arkdo.

## Signing

The Windows installer isn't signed at all (M05, decision 2).

The Mac's app isn't signed by a registered developer or notarized (M02, decision 2). It has an ad-hoc signature (`signingIdentity` is `-` in `tauri.macos.conf.json`), which needs no account: it seals the bundle, so macOS offers **Open Anyway** for a download rather than taking it for damaged.

## Building the bundle locally

On Windows, `npm run build` leaves the installer in `target/release/bundle/nsis/`. The first build downloads NSIS. Running it installs over an Arkdo that's already there.

`npm run build` on the Mac leaves `Arkdo.app` and the `.dmg` in `target/release/bundle/`, with the licenses' file in the app (APP-6.2). Building the `.dmg` arranges its window with Finder, which macOS may ask to allow; `CI=true npm run build` skips that, as the workflow does.

To try a bundle without touching the installed Arkdo's session and settings, give it a name and identifier of its own:

```sh
CI=true npm run build -w app -- --bundles app --config '{"identifier":"net.seannormoyle.arkdo.test","productName":"ArkdoTest"}'
```

Open a document with it by `open -a <path to the app> notes.md`, which reaches it as Finder's double-click does. Quit it before building again, or the old one keeps answering. Delete it afterwards, with its folders in `~/Library` (`Application Support`, `Caches` and `WebKit`), so macOS doesn't go on offering it for Markdown.
