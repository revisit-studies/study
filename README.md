# Recording UI evidence for ReVISit PR #1658

Captured 51 individual PNGs from `cc21259c858ddff651b4bc0b29a82fae672a3240`. Contact sheets contain the same screenshots, with captions.

- [Capture setup](sheets/01-setup.png) · 8 screenshots
- [Participant access and interruptions](sheets/02-participant-errors.png) · 10 screenshots
- [Active recording and navigation](sheets/03-active-media.png) · 10 screenshots
- [Pause and Hold to talk](sheets/04-pause-and-talk.png) · 7 screenshots
- [Development and Demo Mode](sheets/05-study-modes.png) · 4 screenshots
- [Whole-monitor selection and recovery](sheets/06-monitor-confirmation.png) · 7 screenshots
- [Restoration and placement](sheets/07-restoration-and-layout.png) · 5 screenshots

## Comparison with the agreement

| Agreed behavior | Observation |
| --- | --- |
| One recording pill and one detailed panel | Every visible recording status used one header pill. The panel listed each applicable medium, preview, error and recovery action. A Hold to talk button appeared separately only on the opt-in trial. |
| Red participant errors | The permission blocker and permission page showed the red pill on denial. The panel identified the affected medium and showed the stock error. Audio-only recovery offered Try again. |
| Orange Development and Demo warnings | Development kept tasks and Browse Components available and offered capture actions. Demo kept tasks available, explained what would record while collecting data, and offered no capture action. |
| Gray pending and off | Pending permission and monitor confirmation showed Waiting. A task with all three sources enabled and zero required recordings showed a gray pill and three Not recording rows. |
| Pointer-only, opt-in Hold to talk | Continuous mode omitted the button. Space on the focused Hold to talk button left the recorder microphone track disabled. A real pointer hold enabled the track and showed Talking. Release returned the label and disabled the track. |
| Pause and resume | Pausing changed the pill, overlaid Paused on both live previews, disabled Hold to talk, and exposed Resume all recordings. The closed pill showed the delayed reminder. Resume restored the active video states and the muted mic state. |
| Required capture interruption | Screen, webcam, and persistent microphone interruption each showed Recording Stopped in the main area, kept the header visible, and showed a red pill. The panel provided the medium-specific reason without a restart control. An audio-only disconnected microphone instead showed its dedicated recovery dialog. |
| Optional capture interruption and restoration | Ending screen sharing on a webcam-only task left the webcam recording and the task visible. After restoring screen capture, the screen showed Not recording on that webcam-only task. In Development Mode, a source lost and restored during a task that records it showed “Recording resumes on the next task.” The panel presents that message in an Error row within the orange warning. The next task showed both sources recording. |
| Whole-monitor confirmation available in the panel | A simulated unknown surface exposed confirmation both in the setup page and panel, in the participant blocker when setup was omitted, and in the recording panel while a webcam-only task continued. A reported browser tab was rejected. A 640 × 360 fake share triggered the advisory preview size mismatch. |
| Study end and analysis replay hide recording controls | The study end and replay of the saved synthetic webcam/audio trial showed zero recording pills or panels. Replay issued zero capture API requests. |
| Title bar off | The pill appeared beside Study actions at the top right, with its panel below. |
| Deferred narrow-header clipping | Reproduced at 375 CSS px with a long study title and Hold to talk. The Hold to talk control extended to x=418 CSS px. |
| Deferred microphone wording | Audio-only denial retained “Your browser blocked the microphone…” and the address-bar instructions. Persistent, combined capture retained “Microphone permission denied.” |

No additional mismatch was observed in this matrix. An initial Hold to talk probe read the waveform's separate microphone track. The corrected probe targeted the recorder's microphone track and confirmed the expected disabled → enabled → disabled transition.

## Evidence method and limits

- The first two screenshots show the Entire Screen Recording study in Development Mode. The other screenshots were captured in Chromium against the PR checkout using small synthetic studies. The harness supplied simulated screen, webcam, and microphone streams and triggered permission decisions and disconnections. Hold to talk was tested with real pointer input, and its recorder microphone track was checked on press and release.
- The shots show the ReVISit interface. Native browser and OS permission prompts, the share picker, physical devices, and cross-browser behavior were outside this capture.
- The gallery includes distinct messages and representative combinations. It includes 375 CSS pixels for the known narrow-header issue. Open any individual PNG for the full-resolution view.

## Capture setup

- [00-preview-screen-setup](png/00-preview-screen-setup.png) · Initial whole-monitor permission page in the shared incognito preview. (1280 × 800 CSS px)
- [01-preview-screen-denial](png/01-preview-screen-denial.png) · Whole-monitor permission denied in the shared preview. The capture action remains available. (1280 × 800 CSS px)
- [02-setup-combined](png/02-setup-combined.png) · Initial combined setup. Combined setup shows the microphone check. (1280 × 1250 CSS px)
- [02-setup-screen](png/02-setup-screen.png) · Initial screen-only setup with a preview area. (1280 × 900 CSS px)
- [02-setup-webcam](png/02-setup-webcam.png) · Initial webcam-only setup with a preview area. (1280 × 900 CSS px)
- [03-setup-ready-combined](png/03-setup-ready-combined.png) · Successful combined setup unlocks Continue. (1280 × 1250 CSS px)
- [03-setup-ready-screen](png/03-setup-ready-screen.png) · Successful screen setup unlocks Continue. (1280 × 900 CSS px)
- [03-setup-ready-webcam](png/03-setup-ready-webcam.png) · Successful webcam setup unlocks Continue. (1280 × 900 CSS px)

## Participant access and interruptions

- [04-required-screen-waiting](png/04-required-screen-waiting.png) · Gray Waiting pill behind the participant Recording required dialog. (1280 × 900 CSS px)
- [05-required-screen-denied](png/05-required-screen-denied.png) · Permission denial turns the pill red and leaves the recovery action in the participant dialog. (1280 × 900 CSS px)
- [07-required-screen-stopped](png/07-required-screen-stopped.png) · Required share loss. Header stays visible above the main-area stop screen. Red panel reports screen sharing stopped and offers no restart. (1280 × 900 CSS px)
- [08-required-webcam-waiting](png/08-required-webcam-waiting.png) · Webcam request unresolved in the simulated browser permission flow. The gray waiting pill and dialog stay visible. (1280 × 900 CSS px)
- [09-required-webcam-denied](png/09-required-webcam-denied.png) · Webcam permission error in the participant blocker. (1280 × 900 CSS px)
- [11-required-mic-checking](png/11-required-mic-checking.png) · On audio-only startup the trial is visible but Next is disabled. The gray Waiting panel explains the pending microphone grant. (1280 × 900 CSS px)
- [12-required-mic-denied](png/12-required-mic-denied.png) · Audio-only denial shows the red pill, existing microphone wording and Try again. (1280 × 900 CSS px)
- [41-required-webcam-stopped](png/41-required-webcam-stopped.png) · A required webcam track ends. The main-area stopped screen remains paired with a red panel giving the medium-specific reason. (1280 × 900 CSS px)
- [42-required-microphone-stopped](png/42-required-microphone-stopped.png) · A required microphone track ends. The main-area stopped screen remains paired with a red panel giving the medium-specific reason. (1280 × 900 CSS px)
- [43-audio-only-disconnected](png/43-audio-only-disconnected.png) · Audio-only microphone disconnect opens the recoverable Microphone required dialog and shows a red pill. (1280 × 900 CSS px)

## Active recording and navigation

- [06-active-screen](png/06-active-screen.png) · Recovery succeeds. Screen-only pill and open panel show a live synthetic preview. (1280 × 900 CSS px)
- [10-active-webcam](png/10-active-webcam.png) · Webcam-only pill and preview. (1280 × 900 CSS px)
- [13-active-mic](png/13-active-mic.png) · Microphone-only recovery succeeds. The open panel confirms audio recording. (1280 × 900 CSS px)
- [18-sw](png/18-sw.png) · Two media recording (sw). Other granted media show Not recording. (1280 × 900 CSS px)
- [19-sm](png/19-sm.png) · Two media recording (sm). Other granted media show Not recording. (1280 × 900 CSS px)
- [20-wm](png/20-wm.png) · Two media recording (wm). Other granted media show Not recording. (1280 × 900 CSS px)
- [21-all-off](png/21-all-off.png) · All capture permissions remain active. The task records none, so the gray pill opens three Not recording rows. (1280 × 900 CSS px)
- [22-end](png/22-end.png) · Study end. No recording pill or panel. (1280 × 900 CSS px)
- [22b-replay](png/22b-replay.png) · Analysis replay of the saved synthetic participant. No recording pill or media permission request. (1280 × 900 CSS px)
- [39-three-media-continuous](png/39-three-media-continuous.png) · Continuous recording shows all three media with no Hold to talk control. Push-to-talk is opt-in. (1280 × 900 CSS px)

## Pause and Hold to talk

- [14-three-media-muted](png/14-three-media-muted.png) · All three media in one pill and panel. The microphone remains muted until Hold to talk is held. (1280 × 900 CSS px)
- [15-three-media-talking](png/15-three-media-talking.png) · Real pointer held down. Talking and all three media active. Space left the microphone muted. (1280 × 900 CSS px)
- [15b-released](png/15b-released.png) · Hold to talk label returns on release and the recorder microphone track is disabled again. (1280 × 900 CSS px)
- [15c-muted-reminder](png/15c-muted-reminder.png) · When the participant stays muted, the Hold to talk tooltip reminds them to press and hold. (1280 × 900 CSS px)
- [16-paused](png/16-paused.png) · Pause shows a gray pill with an orange outline, adds Paused overlays, and disables Hold to talk. (1280 × 900 CSS px)
- [17-resumed](png/17-resumed.png) · Resume restores screen and webcam while microphone returns to Hold to talk. (1280 × 900 CSS px)
- [40-paused-reminder](png/40-paused-reminder.png) · With recordings paused and the panel closed, the delayed tooltip directs the participant to Resume all recordings. (1280 × 900 CSS px)

## Development and Demo Mode

- [23-development-browse-missing](png/23-development-browse-missing.png) · Browse Components in Development Mode. Trial remains usable and orange panel lists missing media. (1280 × 900 CSS px)
- [24-development-browse-denial](png/24-development-browse-denial.png) · Explicit screen, webcam and microphone denials while browsing. Orange pill remains a warning and the panel shows each error. (1280 × 900 CSS px)
- [25-demo-missing](png/25-demo-missing.png) · Demo Mode explains that the three media would record when collecting data. The task stays visible and the panel has no capture actions. (1280 × 900 CSS px)
- [38-development-participant-view](png/38-development-participant-view.png) · After reloading in Development Mode, Participant View keeps the trial visible and offers to restore the webcam. (1280 × 900 CSS px)

## Whole-monitor selection and recovery

- [26-monitor-wrong-surface](png/26-monitor-wrong-surface.png) · Whole-monitor study rejects a reported browser tab. Setup and the red panel explain how to recover. (1280 × 900 CSS px)
- [27-monitor-setup-pending](png/27-monitor-setup-pending.png) · Unknown surface on setup shows the synthetic preview, confirmation, and advisory size mismatch. (1280 × 900 CSS px)
- [28-monitor-setup-panel-pending](png/28-monitor-setup-panel-pending.png) · The same monitor confirmation is available in the gray Waiting panel. (1280 × 900 CSS px)
- [29-optional-screen-lost-webcam-continues](png/29-optional-screen-lost-webcam-continues.png) · Screen sharing ends on a webcam-only task. Screen reports a recoverable error while webcam keeps recording. (1280 × 900 CSS px)
- [30-monitor-panel-webcam-only](png/30-monitor-panel-webcam-only.png) · The webcam-only task can confirm a re-shared monitor from its open recording panel. (1280 × 900 CSS px)
- [31-optional-source-restored](png/31-optional-source-restored.png) · Screen sharing restored during webcam-only task. Screen remains off for this task and webcam remains active. (1280 × 900 CSS px)
- [37-monitor-blocker-pending](png/37-monitor-blocker-pending.png) · When setup was skipped, the participant Recording required modal also offers monitor confirmation and Stop sharing. (1280 × 900 CSS px)

## Restoration and placement

- [32-development-interrupted](png/32-development-interrupted.png) · Development Mode interruption leaves the trial and webcam recording available. (1280 × 900 CSS px)
- [33-restored-resumes-next-task](png/33-restored-resumes-next-task.png) · Restarted screen records again on the next task, as stated in the panel. Webcam continues. (1280 × 900 CSS px)
- [34-restored-now-recording](png/34-restored-now-recording.png) · Advancing to the next task reactivates recording of the restored screen alongside webcam. (1280 × 900 CSS px)
- [35-no-titlebar](png/35-no-titlebar.png) · Title bar off. One pill and open panel beside Study actions in the fixed upper-right corner. (1280 × 900 CSS px)
- [36-narrow-header-clipping](png/36-narrow-header-clipping.png) · At 375 CSS pixels a recording or study header control extends past the viewport. Narrow header clipping was deferred. (375 × 800 CSS px)
