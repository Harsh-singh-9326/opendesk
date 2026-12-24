# OpenDesk Android preview on Windows

Use an Intel or AMD Windows PC with virtualization enabled. Run only one virtual phone. The launcher uses two virtual CPU cores and requests 1536 MB of Android memory. The emulator and Windows need additional memory.

1. Install [Android Studio](https://developer.android.com/studio) and run its setup wizard. In SDK Manager, open SDK Tools and install **Android SDK Command-line Tools (latest)**. Set ANDROID_HOME only if the SDK is outside the default location.
2. Extract the entire test ZIP to a writable folder. Double-click **Start-OpenDesk.cmd**. The launcher uses the installed SDK and Android Studio Java runtime. It requests missing emulator tools and the Android 15 x86_64 system image. Review any SDK license prompts. If the acceleration check fails, consult [Windows emulator acceleration](https://developer.android.com/studio/run/emulator-acceleration).
3. The launcher creates or reuses **OpenDesk_API35** on emulator port 5580. It installs the preview with application ID `org.opendesk.suite.preview` and copies generated files to **Downloads → samples**. The preview is separate from the regular app. Reinstalling updates the preview and retains its data.
4. Open the sample PDF from Files. Check that blank side margins shrink. Double-tap the page to enlarge it and tap **Fit** to restore the paper edges. Check the menu by tap and swipe. Go to page two, tap **Edit PDF**, return to page one, choose **Tools** and then **Fit**. Both page edges should remain visible. Rotate and try the same actions. Check Word, Grid and Slides with the other files. Use **Save** and **Save a copy to device**, then reopen the exported file from Files.

If you already have an x86_64 Android virtual phone, you can drag the APK onto its running emulator window. Use the ARM64 build on ARM phones. Close the emulator window to release its memory.

For repository use, the launcher also looks for the v4.4.7 APK in the repository's dist folder. The sample documents are supplied with the ZIP.
