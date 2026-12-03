# Screen Recording

This is a demo of the library `screen-recording`.

Use this optional setup component to explain screen sharing, preview capture, and check the mic when configured. For webcam-only recording, use the webcam-recording library.

## Available Components

- screenRecordingPermission

## Available Sequences

None

## Additional Description

The `screenRecordingPermission` component provides a dedicated setup step. If the study omits it, the first screen-recorded task asks the participant to share. Set `recordScreen: false` on introductions that should open before sharing. See [Record Screen and Webcam](https://revisit.dev/docs/designing-studies/record-screen/) for setup and participant permission details.

To require a verified entire-monitor share, set `uiConfig.requireEntireScreen` to `true` alongside `uiConfig.recordScreen: true`. Outside Development Mode, participants must start a new share after reloading a screen-recorded task.
