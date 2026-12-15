# Screen Recording

This is a demo of the library `screen-recording`.

Use this optional setup component to explain screen sharing, preview capture, and check the mic when configured. For webcam-only recording, use the webcam-recording library.

## Available Components

- screenRecordingPermission

## Available Sequences

None

## Additional Description

The `screenRecordingPermission` component provides a dedicated setup step. If the study omits it, the first screen-recorded task asks the participant to share. Set `recordScreen: false` on introductions that should open before sharing. Set `uiConfig.requireEntireScreen` to `true` alongside `uiConfig.recordScreen: true` to require an entire-monitor share. If the browser cannot report what was shared, participants must confirm in the preview that they shared an entire monitor. Outside Development Mode, participants must start a new share after reloading a screen-recorded task. See [Record Screen and Webcam](https://revisit.dev/docs/designing-studies/recording/record-screen/) for setup and participant permission details.
