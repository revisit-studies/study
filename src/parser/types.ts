export type { ParticipantData, ParticipantDataWithStatus } from '../storage/types';
export type { StoredAnswer, ParticipantMetadata } from '../store/types';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
export interface JsonObject {
  [key: string]: JsonValue;
}
export type JsonArray = JsonValue[];

/** Primitive values in a participant's declared global store. Types are inferred from initialValue. */
export type GlobalStoreValue = string | number | boolean;
export type GlobalStoreValues = Record<string, GlobalStoreValue>;
export interface GlobalVariableDeclaration extends Pick<ShortTextResponse, 'minCharLength' | 'maxCharLength' | 'minWordLength' | 'maxWordLength' | 'textValidation' | 'builtInValidation'> {
  initialValue: GlobalStoreValue;
  /** Inclusive bound, valid only for a numeric initialValue. */
  min?: number;
  /** Inclusive bound, valid only for a numeric initialValue. */
  max?: number;
  strictMin?: number;
  strictMax?: number;
}
export type GlobalVariableDeclarations = Record<string, GlobalVariableDeclaration | GlobalStoreValue>;
export type GlobalStoreOperation = 'set' | 'add' | 'subtract' | 'multiply' | 'divide' | 'append' | 'prepend' | 'and' | 'or' | 'toggle';
/** Transform the operand before applying the action; reverse operations use value op operand. */
export type GlobalStoreOperandTransform = {
  operation: 'add' | 'subtract' | 'multiply' | 'divide' | 'subtractFrom' | 'divideInto';
  value: number;
} | { operation: 'not' };
export type GlobalStoreOperand = ({
  /** Defaults to the current response's submitted answer. */
  source?: 'answer';
  value?: never;
} | {
  source: 'literal';
  value: GlobalStoreValue;
}) & { transforms?: GlobalStoreOperandTransform[] };
export interface GlobalStoreAction {
  variable: string;
  operation: GlobalStoreOperation;
  /** Omit to use the current answer directly. Not applicable to toggle. */
  operand?: GlobalStoreOperand;
}
/** A numeric literal or an exact reference to a declared numeric store value. */
export type GlobalStoreNumber = number | `{{globalVariables.${string}}}`;

/**
 * The GlobalConfig is used to generate the list of available studies in the UI.
 * This list is displayed on the landing page when running the app.
*/
export interface GlobalConfig {
  /** A required json schema property. This should point to the GitHub link for the version of the schema you would like. See examples in the public folder for more information. */
  $schema: string;
  /** An optional path to a Markdown file that explains what this set of studies is about. This should be a relative path from the public folder or an absolute URL. When provided, the document is shown on the left side of the landing page and the studies are shown as cards on the right. */
  introductionPath?: string;
  /** Landing-page tabs in display order. Unassigned studies use the configured Studies tab, or a default Studies tab appended after configured tabs. If omitted or empty, all studies appear in Studies. */
  tabs?: {
    /** A unique, non-blank tab name. Study assignments and the tab URL parameter reference this exact label. */
    label: string;
    /** An optional Markdown description displayed above the studies in this tab. */
    description?: string;
    /** Optional sections within this tab, in display order. When present, studies are shown under group headings with side navigation; studies without a group appear in a trailing "Other" group. */
    groups?: {
      /** A unique, non-blank group name within this tab. Study assignments reference this exact label. */
      label: string;
      /** An optional Markdown description displayed under the group heading. */
      description?: string;
    }[];
  }[];
  /** A required property that specifies the options for the configList property. */
  configs: {
    /** The key is used to identify the study config file. This key is used in the configList property. */
    [key: string]: {
      /** The path to the study config file. This should be a relative path from the public folder. */
      path: string;
      /** Indicates whether the study is a test study. This is used to hide the study from the landing page. */
      test?: boolean;
      /** The exact label of a configured tab. Unassigned studies appear in the default Studies tab. */
      tab?: string;
      /** The exact label of a group defined on this study's tab. Ungrouped studies in a grouped tab appear in a trailing "Other" group. */
      group?: string;
    };
  };
  /** A required property that is used to generate the list of available studies in the UI. This list is displayed on the landing page when running the app. */
  configsList: string[];
}

/**
 * The StudyMetadata is used to describe certain properties of a study.
 * Some of this data is displayed on the landing page when running the app, such as the title and description.
 * Below is an example of a StudyMetadata entry in your study configuration file:
 * ```json
 * "studyMetadata" : {
 *   "title": "My New Study",
 *   "version": "pilot",
 *   "authors": [
 *     "Jane Doe",
 *     "John Doe"
 *   ],
 *   "date": "2026-02-23",
 *   "description": "This study is meant to test your ability.",
 *   "organizations": [
 *     "The reVISit Team",
 *     "The Other Team"
 *   ]
 * }
 * ```
*/
export interface StudyMetadata {
  /** The title of your study, shown on the landing page. */
  title: string;
  /** The version of your study. When you change a configuration file after a study has already been distributed to participants, you can change the version number so that the participants who see this new configuration file can be identified. */
  version: string;
  /** The authors of your study. */
  authors: string[];
  /** The date of your study, may be useful for the researcher. */
  date: string;
  /** The description of your study, shown on the landing page. */
  description: string;
  /** The organizations that are associated with your study. */
  organizations: string[];
  /** An optional preview image of your study, shown at the top of its landing-page card. This should be a relative path from the public folder or an absolute URL. */
  thumbnail?: string;
}

/**
 * @ignore
 */
export type ResponseBlockLocation = 'sidebar' | 'aboveStimulus' | 'belowStimulus' | 'stimulus';
export type ConfigResponseBlockLocation = Exclude<ResponseBlockLocation, 'stimulus'>;
export type NextButtonAlignment = 'left' | 'center' | 'right';

/**
 * UserBrowser is used to define a minimum browser requirement for the study to run.
 */
export type UserBrowser = {
  /** Name of the browser. e.g. chrome, firefox, safari. */
  name: string;
  /** Minimum version of the browser to support. */
  minVersion?: number;
};

/** Rules specifying which browsers and their minimum versions the study supports. */
export type BrowserRules = {
  /** List of browser types and their minimum version to support. */
  allowed: UserBrowser[];
  /** Optional message to be displayed when browser criteria are not met. */
  blockedMessage?: string;
};

export type UserDevice = 'desktop' | 'tablet' | 'mobile';

/** Rules specifying which device types the study supports. */
export type DeviceRules = {
  /** List of device types to support. */
  allowed: UserDevice[];
  /** Optional message to be displayed when device criteria are not met. */
  blockedMessage?: string;
}

export type UserInput = 'mouse' | 'touch'

/** Rules specifying which input methods the study supports. */
export type InputRules = {
  /** List of inputs to support. */
  allowed: UserInput[];
  /** Optional message to be displayed when input criteria are not met. */
  blockedMessage?: string;
}

/** Rules specifying which minimum screen dimensions for the study. */
export type DisplayRules = {
  /** The minimum screen height size for the study */
  minHeight: number;
  /** The minimum screen width size for the study */
  minWidth: number;
  /** The maximum screen height size for the study */
  maxHeight?: number;
  /** The maximum screen width size for the study */
  maxWidth?: number;
  /** Optional message to be displayed when display criteria are not met. */
  blockedMessage?: string;
};

/**
 * The StudyRules are used to define a study's constraints to determine whether a participant can take the study.
 * If the criteria are not met, a warning message will be displayed.
 * Below is an example of a StudyRules entry in your study configuration file:
 * ```json
 * {
 *   "studyRules": {
 *     "display": {
 *       "minHeight": 400,
 *       "minWidth": 800
 *     },
 *     "browsers": {
 *       "allowed": [
 *         {
 *           "name": "chrome",
 *           "minVersion": 100
 *         },
 *         {
 *           "name": "firefox",
 *           "minVersion": 100
 *         },
 *         {
 *           "name": "safari",
 *           "minVersion": 10
 *         }
 *       ],
 *       "blockedMessage": "This study can only run in chrome, firefox, or safari."
 *     },
 *     "devices": {
 *       "allowed": ["tablet", "desktop", "mobile"]
 *     },
 *     "inputs": {
 *       "allowed": ["touch", "mouse"]
 *     }
 *   }
 * }
 * ```
 */
export interface StudyRules {
  /** Display size constraints */
  display?: DisplayRules;
  /** Browser constraints */
  browsers?: BrowserRules;
  /** Browser constraints */
  devices?: DeviceRules;
  /** Input constraints */
  inputs?: InputRules;
}

export type Styles = {
  /** Sizing */
  height?: string;
  width?: string;
  minHeight?: string;
  minWidth?: string;
  maxHeight?: string;
  maxWidth?: string;

  /** Positioning */
  position?: 'static' | 'relative' | 'absolute' | 'fixed' | 'sticky';
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;

  /** Spacing */
  margin?: string;
  padding?: string;

  /** Border */
  border?: string;
  borderRadius?: string;

  /** Background */
  background?: string;
  backgroundColor?: string;
  backgroundImage?: string;
  backgroundPosition?: string;
  backgroundSize?: string;

  /** Filter */
  filter?: string;

  /** Typography */
  color?: string;
  font?: string;
  fontFamily?: string;
  fontSize?: string;
  fontStyle?: 'normal' | 'italic' | 'oblique';
  fontWeight?: string | number;
  textAlign?: 'start' | 'center' | 'end' | 'justify' | 'left' | 'right' | 'match-parent';
  textDecoration?: 'none' | 'underline' | 'overline' | 'line-through' | 'underline-overline';
  textTransform?: 'capitalize' | 'lowercase' | 'none' | 'uppercase';
  letterSpacing?: string;
  wordSpacing?: string;
  lineHeight?: string | number;

  /** Transform */
  transform?: string;
};

/**
 * The UIConfig is used to configure the UI of the app.
 * This includes the logo, contact email, and whether to show a progress bar.
 * The UIConfig is also used to configure the sidebar, which can be used to display the task instructions and capture responses. Below is an example of how the `uiConfig` would look in your study configuration (note, there are optional fields that are not shown here):
 * ```json
 * uiConfig:{
 *   "logoPath": "<study-name>/assets/logo.jpg",
 *   "contactEmail": "contact@revisit.dev",
 *   "withProgressBar": true,
 *   "withSidebar": true,
 *   "nextButtonAlignment": "center",
 *   "helpTextPath": "<study-name>/assets/help.md",
 *   "autoDownloadStudy": true,
 *   "autoDownloadTime": 5000,
 *   "studyEndMsg": "Thank you for completing this study. You're the best!",
 *   "studyEndAutoRedirectURL": "https://app.prolific.com/submissions/complete?cc=abc123",
 *   "studyEndAutoRedirectDelay": 10000,
 *   "windowEventDebounceTime": 500,
 *   "urlParticipantIdParam": "PROLIFIC_ID",
 *   "numSequences": 500
 * }
 * ```
 * In the above, the `<study-name>/assets/` path is referring to the path to your individual study assets. It is common practice to have your study directory contain an `assets` directory where all components and images relevant to your study reside. Note that this path is relative to the `public` folder of the repository - as is all other paths you define in reVISit (aside from React components whose paths are relative to `src/public`.)
 */
export interface UIConfig {
  // Required fields
  /** The path to the logo image. This is displayed on the landing page and the header, and in previews of shared study links. Link previews can't show SVG, so for an SVG logo they use a PNG, JPG, GIF, or WebP file with the same name in the same folder (for example, `logo.png` next to `logo.svg`) and otherwise fall back to the reVISit logo. */
  logoPath: string;
  /** The email address that used during the study if a participant clicks contact. */
  contactEmail: string;
  /** Controls whether the progress bar is rendered in the study. */
  withProgressBar: boolean;
  /** Controls whether the left sidebar is rendered at all. Required to be true if your response's location is set to sidebar for any question. */
  withSidebar: boolean;

  // Optional fields
  /** The study's color mode. Defaults to light. userPreference uses the participant's system preference. */
  colorMode?: 'light' | 'dark' | 'userPreference';
  /** The width of the left sidebar. Defaults to 300. */
  sidebarWidth?: number;
  /** Controls whether the title should be hidden in the study. */
  showTitle?: boolean;
  /** Controls whether the title bar should be hidden in the study. */
  showTitleBar?: boolean;
  /** The location of the instructions. */
  instructionLocation?: ConfigResponseBlockLocation;
  /** The path to the help text file. This is displayed when a participant clicks help. Markdown is supported. */
  helpTextPath?: string;
  /** Whether enter key should move to the next question. Defaults to false. */
  nextOnEnter?: boolean;
  /** The text to display on the next button. */
  nextButtonText?: string;
  /** The location of the next button. */
  nextButtonLocation?: ConfigResponseBlockLocation;
  /** The horizontal alignment of the navigation action group. Defaults to right. */
  nextButtonAlignment?: NextButtonAlignment;
  /** The time in milliseconds to wait before the next button is enabled. */
  nextButtonEnableTime?: number;
  /** The time in milliseconds to wait before the next button is disabled. */
  nextButtonDisableTime?: number;
  /** The text that is displayed on the previous button. */
  previousButtonText?: string;
  /** Whether to redirect a timed out participant to a rejection page. This only works for components where the `nextButtonDisableTime` field is set. */
  timeoutReject?: boolean;
  /** Enable answer checking and feedback when a component omits provideFeedback and has no answer-level feedback. Defaults to false. */
  provideFeedback?: boolean;
  /** The number of answer-checking attempts allowed for the component. Defaults to 2. Check Answer grades responses before Next can continue. With hideCheckAnswerButton, Next performs the check first. Incorrect answers block continuing unless allowFailedTraining is true and attempts are exhausted. The final failed attempt reveals accepted answers. Set -1 for unlimited attempts, requiring a correct answer and hiding the reveal. */
  trainingAttempts?: number;
  /** Allow continuing with incorrect answers after attempts are exhausted. Defaults to true. */
  allowFailedTraining?: boolean;
  /** Whether or not we want to utilize think-aloud features. If true, will record audio on all components unless deactivated on individual components. Defaults to false. */
  recordAudio?: boolean;
  /** Enables a click-and-hold microphone button instead of continuous recording. When true, audio is muted by default and is recorded only while the button is held. When false, recording starts immediately and can be paused/resumed via the microphone button. Defaults to false. */
  clickToRecord?: boolean;
  /** Record the screen by default. Individual components can override this setting. Defaults to false. Include $screen-recording.components.screenRecordingPermission for a dedicated setup step. Otherwise, the first screen-recorded task prompts participants to share. */
  recordScreen?: boolean;
  /** Require an entire-monitor share for recorded tasks. When the browser does not report the capture source type, participants confirm their share in the preview. Use studyRules.browsers.allowed to restrict which browsers can participate. Requires recordScreen: true. Defaults to false. */
  requireEntireScreen?: boolean;
  /** Whether or not we want to utilize webcam recording. If true, will record webcam video on all components unless deactivated on individual components. Defaults to false. Studies using webcam without screen capture should include the webcam permission component before any recorded component. Studies combining webcam with screen capture should use the screen recording permission component. */
  recordWebcam?: boolean;
  /** Show a header button that lets participants pause and resume all active recordings (screen, webcam, and microphone). While paused, the recordings keep running but capture black video frames and silent audio, so their timelines stay aligned. Individual components can override this setting. Defaults to false. */
  allowPauseRecording?: boolean;
  /** Desired fps for recording screen. If possible, this value will be used, but if it's not possible, the user agent will use the closest possible match. */
  recordScreenFPS?: number;
  /** Whether or not to capture game controller input into windowEvents. If true, gamepad button and axis events are recorded on all components unless deactivated on individual components. Defaults to false. Browsers do not expose a gamepad to the page until the participant presses a button on it, so nothing is captured before that first press. */
  captureGamepad?: boolean;
  /** Whether to prepend questions with their index (+ 1). This should only be used when all questions are in the same location, e.g. all are in the side bar. */
  enumerateQuestions?: boolean;
  /** Whether to show the response dividers. Defaults to false. */
  responseDividers?: boolean;
  /** Debounce time in milliseconds for automatically tracked window events. Defaults to 100. E.g 100 here means 1000ms / 100ms = 10 times a second, 200 here means 1000ms / 200ms = 5 times per second  */
  windowEventDebounceTime?: number;
  /** The message to display when the study ends. */
  studyEndMsg?: string;
  /** The URL which participants will be auto-redirected to when the study ends. The default time before redirecting is 10 seconds, but this can be configured with the studyEndAutoRedirectDelay field. */
  studyEndAutoRedirectURL?: string;
  /** The duration after which participants will be auto-redirected to the URL specified in studyEndAutoRedirectURL. Defaults to 10000 milliseconds (10 seconds). */
  studyEndAutoRedirectDelay?: number;
  /** Controls whether the study data is automatically downloaded at the end of the study. */
  autoDownloadStudy?: boolean;
  /** The time in milliseconds to wait before automatically downloading the study data. */
  autoDownloadTime?: number;
  /** The number of sequences to generate for the study. This is used to generate the random sequences for the study. Defaults to 1000. */
  numSequences?: number;
  /** If the participant ID is passed in the URL, this is the name of the querystring parameter that is used to capture the participant ID (e.g. PROLIFIC_ID). This will allow a user to continue a study on different devices and browsers. */
  urlParticipantIdParam?: string;
  /** The default name field for a participant. Directs reVISit to use the task and response id as a name in UI elements. For example, if you wanted the response 'prolificId' from the task 'introduction' to be the name, this field would be 'introduction.prolificId' */
  participantNameField?: string;
  /** The path to the external stylesheet file. */
  stylesheetPath?: string;
}

/**
 * The NumberOption interface is used to define the options for a slider response.
 * The label is the text that is displayed to the user, and the value is the value that is stored in the data file.
 */
export interface NumberOption {
  /** The label displayed to participants. */
  label: string;
  /** The value stored in the participant's data. */
  value: number;
}

/**
 * The StringOption interface is used to define the options for a dropdown, radio, buttons, checkbox, matrix, and ranking response.
 * The label is the text that is displayed to the user, and the value is the value that is stored in the data file.
 */
export interface StringOption {
  /** The label displayed to participants. Markdown is supported. */
  label: string;
  /** The value stored in the participant's data. Defaults to label. */
  value?: string;
  /** The description that is displayed when the participant hovers over the option. This does not accept markdown. */
  infoText?: string;
}

export interface ButtonOption extends StringOption {
  /** Keyboard shortcut for this button (e.g., "r", "ArrowLeft", or "Shift+X"). */
  key?: string;
}

/**
 * The MatrixQuestionOption interface is used to define the question options for matrix responses.
 * The label is the fallback text displayed to participants, and the value is the key stored in the participant's data.
 * The optional left and right labels allow bipolar rows to label each side of the matrix without changing stored values.
 * When `leftLabel` is specified, it takes precedence over `label` for the left-side row text.
 */
export interface MatrixQuestionOption extends StringOption {
  /** The label displayed on the left side of the matrix row. Takes precedence over label when specified. Defaults to label. */
  leftLabel?: string;
  /** The label displayed on the right side of the matrix row. */
  rightLabel?: string;
}

/** StringOption normalized to always include a value. */
export interface ParsedStringOption extends Omit<StringOption, 'value'> {
  value: string;
  key?: string;
}

/** MatrixQuestionOption normalized to always include a value. */
export interface ParsedMatrixQuestionOption extends Omit<MatrixQuestionOption, 'value'> {
  value: string;
}

export type EqualityComparison = 'equals' | 'doesNotEqual';

export type StringComparison =
  | 'matchesRegex'
  | 'contains'
  | 'doesNotContain';

export type NumericComparison =
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'greaterThan'
  | 'greaterThanOrEqual';

export type ValueCondition =
  | {
      comparison: EqualityComparison;
      value: string | number | boolean | string[];
    }
  | {
      comparison: StringComparison;
      value: string;
    }
  | {
      comparison: NumericComparison;
      value: number;
    };

/**
 * Controls visibility based on another response's answer in the same component.
 * List equality comparisons ignore selection order.
 * Unanswered or conditionally hidden controlling responses never satisfy a condition.
 */
export type ResponseVisibilityCondition = ({ globalVariable: string; responseId?: never } & ValueCondition) | {
  responseId: string;
  globalVariable?: never;
} & (
  | ValueCondition
  | {
      comparison: 'isCorrect';
      value: boolean;
    }
);

/**
 * The BaseResponse interface is used to define the required fields for all responses.
 * Other Response interfaces inherit properties from the BaseResponse interface.
 * Therefore, all responses must include these properties.
 */
export interface BaseResponse {
  /** Apply these actions to the final submitted answer, in declared order. */
  onSubmit?: GlobalStoreAction[];
  /** The id of the response. This is used to identify the response in the data file. */
  id: string;
  /** Path under `src/public/` to response code. Custom responses require a default React component. Any response code module may export `validate(value, values, response)` to return an error message, a boolean validity result, or null for valid input. It may separately export `score(value, values, response, expected?)` to return a boolean or a score from 0 to 1; null uses ordinary correct-answer matching. `expected` is the configured correct answer when correctness is checked. */
  path?: string;
  /** The prompt that is displayed to the participant. You can use markdown here to render images, links, etc. */
  prompt: string;
  /** The secondary text that is displayed to the participant under the prompt. This does not accept markdown. */
  secondaryText?: string;
  /** The description that is displayed when the participant hovers over the response. This does not accept markdown. */
  infoText?: string;
  /** Controls whether the response is required to be answered. Defaults to true. */
  required?: boolean;
  /** Controls the response location. These might be the same for all responses, or differ across responses. Defaults to `belowStimulus` */
  location?: ConfigResponseBlockLocation;
  /** You can provide a required value, which makes it so a participant has to answer with that value. */
  requiredValue?: unknown;
  /** You can provide a required label, which makes it so a participant has to answer with a response that matches label. */
  requiredLabel?: string;
  /** Use to capture querystring parameters in answers such as participant_name. See the examples for how this is used, but prefer `uiConfig.urlParticipantIdParam` if you are capturing a participant ID. */
  paramCapture?: string;
  /** Controls whether the response is hidden. */
  hidden?: boolean;
  /** Renders the response with a trailing divider. If present, will override the divider setting in the components or `uiConfig`. */
  withDivider?: boolean;
  /** Renders the response with an option for "I don't know". This counts as a completed answer for the validation. */
  withDontKnow?: boolean;
  /** The path to the external stylesheet file. */
  stylesheetPath?: string;
  /** You can set styles here, using React CSSProperties, for example: `{"width": 100}` or `{"width": "50%"}` */
  style?: Styles;
  /** Exclude response from randomization. If present, will override the `responseOrder` randomization setting in the components. Defaults to false. */
  excludeFromRandomization?: boolean;
  /** Show this response only when another response in this component satisfies the condition. */
  visibleIf?: ResponseVisibilityCondition;
  /** Delay in milliseconds before an element activates. Must be non-negative; defaults to 0 meaning the element is always active. @minimum 0 */
  delay?: number;
}

/**
 * The NumericalResponse interface is used to define the properties of a numerical response.
 * NumericalResponses render as a text input that only accepts numbers, and can optionally have a min and max value, or a placeholder.
 * ```json
 * {
 *   "id": "q-numerical",
 *   "prompt": "Numerical example",
 *   "location": "aboveStimulus",
 *   "type": "numerical",
 *   "default": 25,
 *   "placeholder": "Enter your age, range from 0 - 120",
 *   "max": 120,
 *   "min": 0
 * }
 * ```
 */
export interface NumericalResponse extends BaseResponse {
  type: 'numerical';
  /** The placeholder text displayed in the input. */
  placeholder?: string;
  /** The default value of the response. Specify a numeric value such as `25` or `3.14`. */
  default?: number;
  /** The minimum value that is accepted in the input. */
  min?: GlobalStoreNumber;
  /** The maximum value that is accepted in the input. */
  max?: GlobalStoreNumber;
  /** Only values above this minimum value are accepted in the input. */
  strictMin?: GlobalStoreNumber;
  /** Only values below this maximum value are accepted in the input. */
  strictMax?: GlobalStoreNumber;
}

/** The validation operations available for short and long text responses. */
export type TextValidationType = EqualityComparison | StringComparison;

/**
 * A validation rule applied to a short or long text response.
 * Rules are evaluated in array order, and the first failing rule is displayed to the participant.
 *
 * For example, the following rules accept only `ReVISit is great`: it must start with `ReVISit`,
 * contain `great`, not contain `invalid`, equal `ReVISit is great`, and not equal `TEST`.
 * See the [MDN regular expression syntax cheat sheet](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions/Cheatsheet)
 * for help writing regular expression patterns.
 * ```json
 * "textValidation": [
 *   {
 *     "type": "matchesRegex",
 *     "value": "^ReVISit"
 *   },
 *   {
 *     "type": "contains",
 *     "value": "great"
 *   },
 *   {
 *     "type": "doesNotContain",
 *     "value": "invalid"
 *   },
 *   {
 *     "type": "equals",
 *     "value": "ReVISit is great"
 *   },
 *   {
 *     "type": "doesNotEqual",
 *     "value": "TEST"
 *   }
 * ]
 * ```
 */
export interface TextValidationRule {
  /** The operation used to validate the response value. */
  type: TextValidationType;
  /**
   * The regular expression pattern or text value used by the validation operation.
   * Must be non-empty for `equals`, `contains`, and `doesNotContain`.
   * Empty `matchesRegex` and `doesNotEqual` values produce a parser warning because they do not restrict responses.
   */
  value: string;
}

/**
 * The DateResponse interface defines a date entered directly or selected with a date picker,
 * or a month or year selected with the corresponding picker.
 * Values are stored as `MM/DD/YYYY`, `MM/YYYY`, or `YYYY` strings based on `options`.
 * Supported years range from `0100` through `9999`.
 * ```json
 * {
 *   "id": "q-date",
 *   "prompt": "Select a date.",
 *   "location": "aboveStimulus",
 *   "type": "date",
 *   "options": "date",
 *   "default": "08/21/2026",
 *   "min": "08/01/2026",
 *   "max": "08/31/2026",
 *   "placeholder": "MM/DD/YYYY"
 * }
 * ```
 */
export interface DateResponse extends BaseResponse {
  type: 'date';
  /** Determines whether participants enter or select a date, or select a month or year with a picker. Defaults to `date`. */
  options?: 'date' | 'month' | 'year';
  /** The placeholder text displayed in the input. Defaults to the format used by `options`. */
  placeholder?: string;
  /** The default value, using the format selected by `options`. Years must be between `0100` and `9999`. */
  default?: string;
  /** The value required for a correct response, using the format selected by `options`. Years must be between `0100` and `9999`. */
  requiredValue?: string;
  /** The earliest value accepted, using the format selected by `options`. Years must be between `0100` and `9999`. */
  min?: string;
  /** The latest value accepted, using the format selected by `options`. Years must be between `0100` and `9999`. */
  max?: string;
}

/**
 * The TimeResponse interface defines a time selected with a time input.
 * Time values are stored as 24-hour `HH:mm` strings, or `HH:mm:ss` when
 * `withSeconds` is `true`.
 * ```json
 * {
 *   "id": "q-time",
 *   "prompt": "Select a time.",
 *   "location": "aboveStimulus",
 *   "type": "time",
 *   "default": "14:28:30",
 *   "min": "09:00:00",
 *   "max": "18:00:00",
 *   "format": "24h",
 *   "withSeconds": true
 * }
 * ```
 */
export interface TimeResponse extends BaseResponse {
  type: 'time';
  /** The default time in 24-hour `HH:mm` format, or `HH:mm:ss` when `withSeconds` is `true`. */
  default?: string;
  /** The time required for a correct response, in 24-hour `HH:mm` format, or `HH:mm:ss` when `withSeconds` is `true`. */
  requiredValue?: string;
  /** The earliest time accepted, in the same format as the response value. */
  min?: string;
  /** The latest time accepted, in the same format as the response value. */
  max?: string;
  /** The format displayed to participants. Defaults to `24h`. Values are always stored in 24-hour format. */
  format?: '12h' | '24h';
  /** Determines whether the input includes seconds. Defaults to `false`. */
  withSeconds?: boolean;
}

/**
 * The built-in validation operations available for short text responses.
 *
 * - `email`: An email in `local@domain.tld` format, such as `test@revisit.dev`.
 * - `phoneNumber`: An international phone number containing 7–15 digits, with an optional leading `+` and hyphens between digits.
 * - `usPhoneNumber`: A 10-digit US phone number in `000-000-0000` format.
 * - `url`: An absolute HTTP or HTTPS URL, such as `https://revisit.dev`.
 */
export type BuiltInValidationType = 'email' | 'phoneNumber' | 'usPhoneNumber' | 'url';

/**
 * The ShortTextResponse interface is used to define the properties of a short text response.
 * ShortTextResponses render as a text input that accepts any text and can optionally have a placeholder.
 * ```json
 * {
 *   "id": "q-short-text",
 *   "prompt": "Short text example",
 *   "location": "aboveStimulus",
 *   "type": "shortText",
 *   "default": "ReVISit is great",
 *   "placeholder": "Enter your answer here",
 *   "minCharLength": 3,
 *   "maxCharLength": 100,
 *   "minWordLength": 2,
 *   "maxWordLength": 20,
 *   "textValidation": [
 *     {
 *       "type": "contains",
 *       "value": "ReVISit"
 *     }
 *   ]
 * }
 * ```
 *
 */
export interface ShortTextResponse extends BaseResponse {
  type: 'shortText';
  /** The placeholder text that is displayed in the input. */
  placeholder?: string;
  /** The default value of the response. Specify a string such as `"Jane Doe"`. */
  default?: string;
  /** The minimum number of characters accepted in the response. */
  minCharLength?: number;
  /** The maximum number of characters accepted in the response. Must be greater than 0 when the response is required. */
  maxCharLength?: number;
  /** The minimum number of whitespace-separated words accepted in the response. */
  minWordLength?: number;
  /** The maximum number of whitespace-separated words accepted in the response. Must be greater than 0 when the response is required. */
  maxWordLength?: number;
  /** Validation rules applied to the response value in array order. */
  textValidation?: TextValidationRule[];
  /** Applies one predefined format from BuiltInValidationType to the response value. */
  builtInValidation?: BuiltInValidationType;
}

/**
 * The LongTextResponse interface is used to define the properties of a long text response.
 * LongTextResponses render as a text area that accepts any text and can optionally have a placeholder.
 * ```json
 * {
 *   "id": "q-name",
 *   "prompt": "What is your first name?",
 *   "location": "aboveStimulus",
 *   "type": "longText",
 *   "default": "I enjoyed this study because...",
 *   "placeholder": "Please enter your comments",
 *   "minCharLength": 20,
 *   "maxCharLength": 500,
 *   "minWordLength": 4,
 *   "maxWordLength": 100,
 *   "textValidation": [
 *     {
 *       "type": "doesNotContain",
 *       "value": "invalid"
 *     }
 *   ]
 * }
 * ```
 *
 */
export interface LongTextResponse extends BaseResponse {
  type: 'longText';
  /** The placeholder text that is displayed in the input. */
  placeholder?: string;
  /** The default value of the response. Specify a string such as `"I enjoyed this study because..."`. */
  default?: string;
  /** The minimum number of characters accepted in the response. */
  minCharLength?: number;
  /** The maximum number of characters accepted in the response. Must be greater than 0 when the response is required. */
  maxCharLength?: number;
  /** The minimum number of whitespace-separated words accepted in the response. */
  minWordLength?: number;
  /** The maximum number of whitespace-separated words accepted in the response. Must be greater than 0 when the response is required. */
  maxWordLength?: number;
  /** Validation rules applied to the response value in array order. */
  textValidation?: TextValidationRule[];
}

/**
 * The LikertResponse interface is used to define the properties of a likert response.
 * LikertResponses render as radio buttons with a user specified number of options, which can be controlled through the numItems. For example, `"numItems": 5` will render 5 radio buttons, and `"numItems": 7` will render 7 radio buttons.
 * LikertResponses can also have a description, and left and right labels.
 * The left and right labels are used to label the left and right ends of the likert scale with values such as 'Strongly Disagree' and 'Strongly Agree'.
 *
 * Example for a five-point Likert Scale:
 * ```json
 * {
 *   "id": "q-satisfaction",
 *   "prompt": "Rate your satisfaction from 1 (not enjoyable) to 5 (very enjoyable).",
 *   "location": "aboveStimulus",
 *   "type": "likert",
 *   "leftLabel": "Not Enjoyable",
 *   "rightLabel": "Very Enjoyable",
 *   "labelLocation": "inline",
 *   "numItems": 5,
 *   "default": 4,
 *   "start": 1,
 *   "spacing": 1
 * }
 * ```
 */
export interface LikertResponse extends BaseResponse {
  type: 'likert';
  /** The number of options to render. */
  numItems: number;
  /** The default value of the response. Specify a rendered option value as a number or string (for example `4` or `"4"`). */
  default?: string | number;
  /** The starting value of the likert scale. Defaults to 1. */
  start?: number;
  /** The spacing between the options. Defaults to 1. */
  spacing?: number;
  /** The left label of the likert scale. E.g Strongly Disagree */
  leftLabel?: string;
  /** The right label of the likert scale. E.g Strongly Agree */
  rightLabel?: string;
  /** The location of the labels. Defaults to inline. */
  labelLocation?: 'above' | 'inline' | 'below';
}

interface BaseMatrixResponse extends BaseResponse {
  /** The answer options (columns). We provide some shortcuts for a likelihood scale (ranging from highly unlikely to highly likely) and a satisfaction scale (ranging from highly unsatisfied to highly satisfied) with either 5 or 7 options to choose from. */
  answerOptions: (StringOption | string)[] | `likely${5 | 7}` | `satisfaction${5 | 7}`;
  /** The question options (rows) are the prompts for each response you'd like to record. Use `leftLabel` and `rightLabel` on object options to display bipolar row labels such as `"Obstructive - Supportive"` on either side of the matrix. */
  questionOptions: (MatrixQuestionOption | string)[];
  /** The order in which the questions are displayed. Defaults to fixed. */
  questionOrder?: 'fixed' | 'random';
}

/**
 * The MatrixRadioResponse interface defines a matrix where each row accepts exactly one selected option.
 * `questionOptions` are rendered as rows, and `answerOptions` are rendered as columns.
 * `answerOptions` can be custom labels/values or one of the built-in shortcuts: `satisfaction5`, `satisfaction7`, `likely5`, `likely7`.
 *
 * Example:
 * ```json
 * {
 *   "id": "multi-satisfaction",
 *   "prompt": "Rate your satisfaction from 1 (not enjoyable) to 5 (very enjoyable) for the following items.",
 *   "location": "aboveStimulus",
 *   "type": "matrix-radio",
 *   "answerOptions": "satisfaction5",
 *   "questionOptions": [
 *     "The tool we created",
 *     {
 *       "label": "Obstructive - Supportive",
 *       "value": "obstructive-supportive",
 *       "leftLabel": "Obstructive",
 *       "rightLabel": "Supportive"
 *     },
 *     "The authors of the tools"
 *   ],
 *   "default": {
 *     "The tool we created": "Highly Satisfied",
 *     "obstructive-supportive": "Satisfied",
 *     "The authors of the tools": "Neutral"
 *   },
 *   "questionOrder": "random"
 * }
 * ```
 */
export interface MatrixRadioResponse extends BaseMatrixResponse {
  type: 'matrix-radio';
  /** The default value of the response by question key. Provide an object where each key is a question value and each value is one answer option value. */
  default?: Record<string, string>;
}

/**
 * The MatrixCheckboxResponse interface defines a matrix where each row can select multiple options.
 * `questionOptions` are rendered as rows, and `answerOptions` are rendered as columns.
 * Defaults are specified per-row as arrays of selected answer option values.
 *
 * Example using custom columns (`answerOptions`):
 * ```json
 * {
 *   "id": "multi-custom",
 *   "prompt": "Which categories do the following items belong to?",
 *   "location": "aboveStimulus",
 *   "type": "matrix-checkbox",
 *   "answerOptions": [
 *     "Has Legs",
 *     "Has Wings",
 *     "Can Swim"
 *   ],
 *   "questionOptions": [
 *     "Dog",
 *     "Snake",
 *     "Eagle",
 *     "Salmon",
 *     "Platypus"
 *   ],
 *   "default": {
 *     "Dog": ["Has Legs"],
 *     "Snake": [],
 *     "Eagle": ["Has Wings"],
 *     "Salmon": ["Can Swim"],
 *     "Platypus": ["Has Legs", "Can Swim"]
 *   }
 * }
 * ```
 */
export interface MatrixCheckboxResponse extends BaseMatrixResponse {
  type: 'matrix-checkbox';
  /** The default value of the response by question key. Provide an object where each key is a question value and each value is an array of selected answer option values. */
  default?: Record<string, string[]>;
  /** The minimum amount of answers given per row for the matrix. */
  min?: number;
  /** The maximum amount of answers given per row for the matrix. */
  max?: number;
}

export type MatrixResponse = MatrixRadioResponse | MatrixCheckboxResponse;

/** Predefined option sets available to dropdown responses. */
export type DropdownOptionPreset = 'countries';

/**
 * The DropdownResponse interface is used to define the properties of a dropdown response.
 * DropdownResponses render as a select input with user specified options.
 * ```json
 * {
 *   "id": "q-color",
 *   "prompt": "What is your favorite color?",
 *   "location": "aboveStimulus",
 *   "type": "dropdown",
 *   "default": "Blue",
 *   "placeholder": "Please choose your favorite color",
 *   "options": ["Red", "Blue"]
 * }
 * ```
 *
 * Here's an example of a multiselect dropdown with minimum and maximum selections:
 *
 * ```json
 * {
 *   "id": "q-multiselect-dropdown",
 *   "prompt": "Select the fruits you like.",
 *   "location": "aboveStimulus",
 *   "type": "dropdown",
 *   "default": ["Banana", "Orange"],
 *   "placeholder": "Select your favorite fruits",
 *   "options": ["Apple", "Banana", "Cherry", "Grape", "Orange", "Strawberry", "Watermelon", "Pineapple"],
 *   "minSelections": 2,
 *   "maxSelections": 4
 * }
 * ```
 *
 * A dropdown can alternatively use a predefined option set:
 * ```json
 * {
 *   "id": "q-country",
 *   "prompt": "Select your country.",
 *   "type": "dropdown",
 *   "options": "countries"
 * }
 * ```
 */
export interface DropdownResponse extends BaseResponse {
  type: 'dropdown';
  /** The placeholder text displayed in the input. Defaults to `Select a country` when `options` is `countries`. */
  placeholder?: string;
  /** The default value of the response. Use a string for single-select dropdowns and a string array for multiselect dropdowns. */
  default?: string | string[];
  /** The options that are displayed in the dropdown, or a predefined option set. */
  options: (StringOption | string)[] | DropdownOptionPreset;
  /** The minimum number of selections that are required. This will make the dropdown a multiselect dropdown. */
  minSelections?: number;
  /** The maximum number of selections that are required. This will make the dropdown a multiselect dropdown. */
  maxSelections?: number;
}

/**
 * The SliderResponse interface is used to define the properties of a slider response.
 * SliderResponses render as a slider input with user specified steps. For example, you could have steps of 0, 50, and 100.
 * ```json
 * {
 *   "id": "q-slider",
 *   "prompt": "How are you feeling?",
 *   "location": "aboveStimulus",
 *   "type": "slider",
 *   "default": 50,
 *   "options": [
 *     {
 *       "label": "Bad",
 *       "value": 0
 *     },
 *     {
 *       "label": "OK",
 *       "value": 50
 *     },
 *     {
 *       "label": "Good",
 *       "value": 100
 *     }
 *   ]
 * }
 * ```
 */
export interface SliderResponse extends BaseResponse {
  type: 'slider';
  /** This defines the steps in the slider and the extent of the slider as an array of objects that have a label and a value. */
  options: NumberOption[];
  /** The default value of the response. Specify a numeric value that falls within the slider range. */
  default?: number;
  /** The starting value of the slider. Defaults to the minimum value. */
  startingValue?: number;
  /** Whether the slider should snap between values. Defaults to false. Slider snapping disables the label above the handle. */
  snap?: boolean;
  /** The step value of the slider. If not provided (and snap not enabled), the step value is calculated as the range of the slider divided by 100. */
  step?: number;
  /** The spacing between the ticks. If not provided, the spacing is the largest power of 10 smaller than the slider range. */
  spacing?: number;
  /** Whether to render the slider with a bar to the left. Defaults to true. */
  withBar?: boolean;
  /** Whether to render the slider with a NASA-tlx style. Defaults to false. */
  tlxStyle?: boolean;
  /** Whether to render the slider with a SMEQ style. Defaults to false. */
  smeqStyle?: boolean;
}

/**
 * The RadioResponse interface is used to define the properties of a radio response. Radios have only one allowable selection.
 * RadioResponses render as a radio input with user specified options, and optionally left and right labels.
 * ```json
 * {
 *   "id": "q-radio",
 *   "prompt": "Radio button example",
 *   "location": "aboveStimulus",
 *   "type": "radio",
 *   "options": ["Option 1", "Option 2", "Option 3"],
 *   "default": "Option 2",
 *   "optionOrder": "random",
 *   "leftLabel": "Left",
 *   "rightLabel": "Right",
 *   "labelLocation": "inline",
 *   "horizontal": true,
 *   "withOther": true
 * }
 * ```
 */
export interface RadioResponse extends BaseResponse {
  type: 'radio';
  /** The options that are displayed as checkboxes, provided as an array of objects, with label and value fields. */
  options: (StringOption | string)[];
  /** The default value of the response. Specify one option value as a string. */
  default?: string;
  /** The order in which the radio buttons are displayed. Defaults to fixed. */
  optionOrder?: 'fixed' | 'random';
  /** The left label of the radio group. Used in Likert scales for example */
  leftLabel?: string;
  /** The right label of the radio group. Used in Likert scales for example */
  rightLabel?: string;
  /** The location of the labels. This only works when horizontal is true. Defaults to inline. */
  labelLocation?: 'above' | 'inline' | 'below';
  /** Whether to render the radio buttons horizontally. Defaults to false, so they render horizontally. */
  horizontal?: boolean;
  /** Whether to render the radios with an "other" option. */
  withOther?: boolean;
}

/**
 * The CheckboxResponse interface is used to define the properties of a checkbox response.
 * CheckboxResponses render as a checkbox input with user specified options.
 * ```json
 * {
 *   "id": "q7",
 *   "prompt": "Checkbox example (not required)",
 *   "location": "aboveStimulus",
 *   "type": "checkbox",
 *   "options": ["Option 1", "Option 2", "Option 3"],
 *   "withDontKnow": true,
 *   "default": ["Option 1", "I don't know"]
 * }
 * ```
 */
export interface CheckboxResponse extends BaseResponse {
  type: 'checkbox';
  /** The options that are displayed as checkboxes, provided as an array of objects, with label and value fields. */
  options: (StringOption | string)[];
  /** The default value of the response. Specify an array of option values. To preselect the "I don't know" checkbox, include `"I don't know"`. */
  default?: string[];
  /** The order in which the checkboxes are displayed. Defaults to fixed. */
  optionOrder?: 'fixed' | 'random';
  /** The minimum number of selections that are required. */
  minSelections?: number;
  /** The maximum number of selections that are required. */
  maxSelections?: number;
  /** Whether to render the checkboxes horizontally. Defaults to false, so they render horizontally. */
  horizontal?: boolean;
  /** Whether to render the checkboxes with an "other" option. */
  withOther?: boolean;
}

/**
 * The RankingResponse interface is used to define the properties of a ranking widget response.
 * RankingResponses render as a ranking widget with user specified options.
 *
 * There are three types of ranking widgets:
 * Ranking Sublist: The participant is asked to rank a subset of items from a larger list.
 * Ranking Categorical: The participant is asked to rank items within categories: HIGH, MEDIUM, and LOW.
 * Ranking Pairwise: The participant is asked to rank items by comparing them in pairs.
 *
 * ```json
 * {
 *   "id": "ranking-sublist",
 *   "type": "ranking-sublist",
 *   "prompt": "Rank your top 2 favorite fruits from the list below",
 *   "location": "belowStimulus",
 *   "options": ["Apple", "Banana", "Orange", "Strawberry", "Grapes"],
 *   "default": {"Orange": "0", "Apple": "1"},
 *   "numItems": 2
 * },
 * {
 *   "id": "ranking-categorical",
 *   "type": "ranking-categorical",
 *   "prompt": "Sort these hobbies into the categories of HIGH, MEDIUM, and LOW based on your level of interest.",
 *   "location": "belowStimulus",
 *   "options": ["Drawing", "Singing", "Hiking", "Dancing", "Photography"],
 *   "default": {"Drawing": "HIGH", "Hiking": "MEDIUM", "Singing": "LOW"}
 * },
 * {
 *   "id": "ranking-pairwise",
 *   "type": "ranking-pairwise",
 *   "prompt": "Which meal would you prefer",
 *   "location": "belowStimulus",
 *   "options": ["Pizza", "Sushi", "Burger", "Pasta", "Salad", "Tacos"],
 *   "default": {"Pizza": "pair-0-high", "Sushi": "pair-0-low"}
 * }
 * ```
*/
export interface BaseRankingResponse extends BaseResponse {
  /** The options that are displayed as ranking options, provided as an array of objects, with label and value fields. */
  options: (StringOption | string)[];
  /** The default value of the response. Provide an object keyed by option value. Values depend on ranking type: index strings for sublist (e.g. `"0"`), category labels for categorical (`"HIGH"`, `"MEDIUM"`, `"LOW"`), and pairwise slots (`"pair-<n>-high"` / `"pair-<n>-low"`). */
  default?: Record<string, string>;
  /** The number of items to rank. Applies only to sublist and categorical ranking widgets. */
  numItems?: number;
  /** The minimum number of items to rank. For sublist ranking it is the number of items, for categorical ranking it is items per category, and for pairwise ranking it is the number of pairs. */
  min?: number;
  /** The maximum number of items to rank. For sublist ranking it is the number of items, for categorical ranking it is items per category, and for pairwise ranking it is the number of pairs. */
  max?: number;
}

export interface RankingSublistResponse extends BaseRankingResponse {
  type: 'ranking-sublist';
}

export interface RankingPairwiseResponse extends BaseRankingResponse {
  type: 'ranking-pairwise';
}

export interface RankingCategoricalResponse extends BaseRankingResponse {
  type: 'ranking-categorical';
  /** Whether all items need to be categorized. Defaults to false. */
  categorizeAll?: boolean;
}

export type RankingResponse = | RankingSublistResponse | RankingPairwiseResponse | RankingCategoricalResponse;

/**
 * The ReactiveResponse interface is used to define the properties of a reactive response.
 * ReactiveResponses render as a list, that is connected to a WebsiteComponent, VegaComponent, or ReactComponent. When data is sent from the components, it is displayed in the list.
 * ```json
 * {
 *   "id": "reactiveResponse",
 *   "prompt": "Answer clicked in the stimulus",
 *   "location": "aboveStimulus",
 *   "type": "reactive"
 * }
 * ```
 */
export interface ReactiveResponse extends BaseResponse {
  type: 'reactive';
}

/**
 * The CustomResponse interface is used to define the properties of a response rendered by React code in `src/public`.
 * This is useful when built-in response types do not fit the interaction you need, but you still want the response to participate in the standard form, validation, provenance, and answer-saving flow.
 *
 * Unlike other response assets, the path for a custom response is relative to the `src/public/` folder.
 * Similar to React stimulus components, we suggest creating a folder named `src/public/{studyName}/assets` to house custom response files for a particular study.
 * The React component must be the default export from the file. You may also optionally export a named `validate` function from the same module.
 *
 * Example:
 * ```json
 * {
 *   "id": "custom-chart-response",
 *   "type": "custom",
 *   "prompt": "Use the custom response to select a chart and confidence.",
 *   "path": "my_study/assets/CustomChartResponse.tsx",
 *   "parameters": {
 *     "chartOptions": ["Bar", "Line", "Scatter"]
 *   },
 *   "default": {
 *     "chartType": "Bar",
 *     "confidence": 70
 *   }
 * }
 * ```
 */
export interface CustomResponse extends BaseResponse {
  type: 'custom';
  /** The path to the react component. This should be a relative path from the src/public folder. */
  path: string;
  /** Parameters passed to the custom response component. */
  parameters?: Record<string, unknown>;
  /** The default value of the response. Must be JSON-serializable. */
  default?: JsonValue;
}

/**
 * The ButtonsResponse interface is used to define the properties of a buttons response.
 * ButtonsResponses render as a list of buttons that the participant can click. When a button is clicked, the value of the button is stored in the data file.
 * Participants can cycle through the options using the arrow keys.
 * ```json
 * {
 *   "id": "buttonsResponse",
 *   "type": "buttons",
 *   "prompt": "Click a button",
 *   "location": "belowStimulus",
 *   "default": "Option 2",
 *   "options": [
 *     "Option 1",
 *     "Option 2",
 *     "Option 3"
 *   ]
 * }
 * ```
 * In this example, the participant can click one of the buttons labeled "Option 1", "Option 2", or "Option 3".
 */
export interface ButtonsResponse extends BaseResponse {
  type: 'buttons';
  options: (ButtonOption | string)[];
  /** The default value of the response. Specify one option value as a string. */
  default?: string;
  /** The order in which the buttons are displayed. Defaults to fixed. */
  optionOrder?: 'fixed' | 'random';
  /** Set to true to hide keybinding indicators on buttons. Defaults to false when keymapping is active, else false. */
  hideKeyVisual?: boolean;
  /** Automatically submit and advance after a button is selected. Defaults to false. */
  autoAdvanceToNextStep?: boolean;
  /** Delay in milliseconds before submitting after a button is selected. Must be non-negative; defaults to 300. @minimum 0 */
  autoAdvanceDelay?: number;
  /** Whether the participant may change or clear a selected button. Defaults to true. */
  allowResponseChange?: boolean;
}

/**
 * The TextOnlyResponse interface is used to define the properties of a text only response.
 * TextOnlyResponses render as a block of text that is displayed to the user. This can be used to display instructions or other information.
 * It does not accept any input from the user.
 * ```json
 * {
 *   "id": "textOnlyResponse",
 *   "type": "textOnly",
 *   "prompt": "This is a text only response, it accepts markdown so you can **bold** or _italicize_ text.",
 *   "location": "belowStimulus",
 *   "restartEnumeration": true
 * }
 * ```
 *
 * In this example, the text only response is displayed below the stimulus and the enumeration of the questions is restarted.
 */
export interface TextOnlyResponse extends Omit<BaseResponse, 'secondaryText' | 'required' | 'requiredValue' | 'requiredLabel' | 'paramCapture' | 'hidden' | 'withDontKnow'> {
  type: 'textOnly';
  /** The markdown text that is displayed to the user. */
  prompt: string;
  /** Whether to restart the enumeration of the questions. Defaults to false. */
  restartEnumeration?: boolean;

  secondaryText?: undefined;
  required?: undefined;
  requiredValue?: undefined;
  requiredLabel?: undefined;
  paramCapture?: undefined;
  hidden?: undefined;
  withDontKnow?: undefined;
}

/*
 * The DividerResponse interface is used to define the properties of a divider response.
 * DividerResponses render as a divider between responses.
 * ```json
 * {
 *   "id": "dividerResponse",
 *   "type": "divider",
 *   "location": "belowStimulus",
 * }
 * ```
 *
 * In this example, the divider is displayed below the stimulus.
 */
export interface DividerResponse extends Omit<BaseResponse, 'prompt' | 'infoText' | 'secondaryText' | 'required' | 'requiredValue' | 'requiredLabel' | 'paramCapture' | 'hidden' | 'withDontKnow'> {
  type: 'divider';

  prompt?: undefined;
  infoText?: undefined;
  secondaryText?: undefined;
  required?: undefined;
  requiredValue?: undefined;
  requiredLabel?: undefined;
  paramCapture?: undefined;
  hidden?: undefined;
  withDontKnow?: undefined;
}

export type Response = NumericalResponse | DateResponse | TimeResponse | ShortTextResponse | LongTextResponse | LikertResponse | DropdownResponse | SliderResponse | RadioResponse | CheckboxResponse | RankingResponse | ReactiveResponse | CustomResponse | MatrixResponse | ButtonsResponse | TextOnlyResponse | DividerResponse;

/** Custom training messages. Arrays select a message for each answer-checking attempt (first entry for attempt 1), repeating the last entry for later attempts. Tokens: {attemptsUsed} and {attemptsLeft}. */
export interface ResponseFeedback {
  /** Message when this response is correct. */
  correctText?: string | string[];
  /** Message when this response is incorrect. Also used after the final attempt when exhaustedText is absent. */
  incorrectText?: string | string[];
  /** Incorrect-feedback message selected by the submitted option value. Falls back to incorrectText when no value matches. */
  incorrectTextByValue?: Record<string, string>;
  /** Message when this response is incorrect and all attempts have been used. */
  exhaustedText?: string | string[];
  /** Progressive hints shown alongside incorrect feedback while attempts remain. One per trial-wide answer-checking attempt, repeating the final hint for later attempts. */
  hints?: string[];
}

/**
 * The Answer interface is used to define the properties of an answer. Answers are used to define the correct answer for a task. These are generally used in training tasks or if skip logic is required based on the answer.
 *
 * The answer field is used to define the correct answer to the question. The acceptableLow and acceptableHigh fields define an inclusive numeric range (also used for skip logic and analysis). Values in the range are correct, as is the answer itself. With a numeric answer, an in-range value that differs from it still scores as correct and allows progression, but numerical and slider responses without a custom scorer show "Almost Correct" feedback that reveals the answer. For example, if the answer is 5, acceptableLow is 4 and acceptableHigh is 6, then 4.5 is almost correct.
 *
 * Here's an example of how to use the Answer interface to define the correct answer to a question:
 *
 * ```json
 * {
 *   "type": "markdown",
 *   "path": "<study-name>/assets/question.md",
 *   "response": [
 *     {
 *       "id": "response1",
 *       "prompt": "What is 2 + 2?",
 *       "location": "belowStimulus",
 *       "type": "numerical"
 *     }
 *   ],
 *   "correctAnswer": [{
 *       "id": "response1",
 *       "answer": 4
 *     }]
 *   }
 * ```
 *
 * In this example, the correct answer to the question "What is 2 + 2?" is 4. If the participant answers 4, they will be considered correct. If they answer anything other than 4, they will be considered incorrect.
 */
export interface Answer {
  /** The id of the answer. This is used to identify the answer in the data file. */
  id: string;
  /** The exact or preferred answer. Optional when acceptableAnswers or a numeric bound defines accepted answers. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  answer?: any;
  /** Inclusive lower bound of the numeric range. Values in the range are correct, or almost correct when they differ from a numeric answer. */
  acceptableLow?: number;
  /** Inclusive upper bound of the numeric range. Values in the range are correct, or almost correct when they differ from a numeric answer. */
  acceptableHigh?: number;
  /** Minimum score from 0 to 1 required for this answer to be considered correct. Defaults to 1. @minimum 0 @maximum 1 */
  correctnessThreshold?: number;
  /** Accepted complete answers, usable on their own or in addition to answer. Each entry is a complete value, such as a checkbox selection array or a ranking value-to-position object. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  acceptableAnswers?: any[];
  /** Whether textual answers must match letter case. Defaults to true. */
  caseSensitive?: boolean;
  /** Customize correct and incorrect feedback and hints for this response. */
  feedback?: ResponseFeedback;
}

/**
 * The BaseIndividualComponent interface is used to define the required fields for all components.
 *
 * All components must include the response field, which is an array of Response interfaces.
 * There are additional optional fields that can be included in a component that help layout the task. These include the nextButtonText, nextButtonLocation, instructionLocation, correctAnswer.
 * There are other fields that can be included in a component that are used to identify the task in the admin panel. These include the meta, description, instruction, and title fields.
 */
export interface BaseIndividualComponent {
  // Required fields for all components
  /** The responses to the component */
  response: Response[];

  // Optional fields
  /** The correct answer to the component. This is used for training trials where the user is shown the correct answer after a guess. */
  correctAnswer?: Answer[];
  /** The meta data for the component. This is used to identify and provide additional information for the component in the admin panel. */
  meta?: Record<string, unknown>;
  /** The description of the component. This is used to identify and provide additional information for the component in the admin panel. */
  description?: string;
  /** Controls whether the progress bar is rendered. If present, will override the progress bar setting in the uiConfig. */
  withProgressBar?: boolean;
  /** Controls whether the left sidebar is rendered at all. Required to be true if your response's location is set to sidebar for any question. If present, will override the sidebar setting in the uiConfig. */
  withSidebar?: boolean;
  /** The width of the left sidebar. If present, will override the sidebar width setting in the uiConfig. */
  sidebarWidth?: number;
  /** Controls whether the title should be hidden in the study. If present, will override the title setting in the uiConfig. */
  showTitle?: boolean;
  /** Controls whether the title bar should be hidden in the study. If present, will override the title bar setting in the uiConfig. */
  showTitleBar?: boolean;
  /** The instruction of the component. This is used to identify and provide additional information for the component in the admin panel. */
  instruction?: string;
  /** The location of the instructions. If present, will override the instruction location setting in the uiConfig. */
  instructionLocation?: ConfigResponseBlockLocation;
  /** The parameters passed to the component. These can be used for variable substitution: in a react-component, they're available as the `parameters` prop; in this component's instruction field and its responses' prompt, secondaryText, and infoText fields, they're substituted as Handlebars variables (`{{variable}}`). The same substitution also applies inside markdown files, and inside a website component's HTML file when its `templated` field is true. */
  parameters?: Record<string, unknown>;
  /** The path to the help text file. This is displayed when a participant clicks help. Markdown is supported. If present, will override the help text path set in the uiConfig. */
  helpTextPath?: string;
  /** Whether enter key should move to the next question. If present, will override the enter key setting in the uiConfig. */
  nextOnEnter?: boolean;
  /** The text to display on the next button. If present, will override the next button text setting in the uiConfig. */
  nextButtonText?: string;
  /** The location of the next button. If present, will override the  next button location setting in the uiConfig. */
  nextButtonLocation?: ConfigResponseBlockLocation;
  /** The horizontal alignment of the navigation action group. If present, will override the alignment setting in the uiConfig. */
  nextButtonAlignment?: NextButtonAlignment;
  /** The time in milliseconds to wait before the next button is enabled. If present, will override the next button enable time setting in the uiConfig. */
  nextButtonEnableTime?: number;
  /** The time in milliseconds to wait before the next button is disabled. If present, will override the next button disable time setting in the uiConfig. */
  nextButtonDisableTime?: number;
  /** The time in milliseconds after which the participant is automatically advanced to the next component without saving answers from the current component. */
  nextButtonAutoAdvanceTime?: number;
  /** Hide the Next button. Defaults to false. Keyboard navigation is controlled separately by nextOnEnter. An auto-advance trial may still show Next when manual navigation is needed. */
  hideNextButton?: boolean;
  /** The time in milliseconds before auto-advance when the warning message is shown. Defaults to 30000. */
  nextButtonAutoAdvanceWarningTime?: number;
  /** The warning message shown before auto-advance. Include `{seconds}` to interpolate the remaining number and `{unit}` to interpolate `second`/`seconds`. */
  nextButtonAutoAdvanceWarningMessage?: string;
  /** Whether to show the previous button. If present, will override the previous button setting in the uiConfig. */
  previousButton?: boolean;
  /** The text that is displayed on the previous button. If present, will override the previous button text setting in the uiConfig. */
  previousButtonText?: string;
  /** Enable answer checking and feedback. Explicit false disables it even with answer-level feedback. When omitted, answer-level feedback enables it before falling back to uiConfig.provideFeedback. */
  provideFeedback?: boolean;
  /** Hide the Check Answer button and grade answers on Next instead. Defaults to false. Feedback must be enabled by provideFeedback or answer-level feedback. */
  hideCheckAnswerButton?: boolean;
  /** The number of training attempts allowed for the component. If present, will override the training attempts setting in the uiConfig. */
  trainingAttempts?: number;
  /** Allow continuing with incorrect answers after attempts are exhausted. Overrides uiConfig.allowFailedTraining. Defaults to true. */
  allowFailedTraining?: boolean;
  /** Whether or not we want to utilize think-aloud features. If present, will override the record audio setting in the uiConfig. */
  recordAudio?: boolean;
  /** Enables a click-and-hold microphone button instead of continuous recording. When true, audio is muted by default and is recorded only while the button is held. When false, recording starts immediately and can be paused/resumed via the microphone button. Defaults to false. */
  clickToRecord?: boolean;
  /** Override the study-wide screen recording setting for this component. Participants must share before accessing a screen-recorded task. Set this to false on introductions that should open before sharing. */
  recordScreen?: boolean;
  /** Whether or not we want to utilize webcam recording. If present, will override the record webcam setting in the uiConfig. Studies using webcam without screen capture should include the webcam permission component before this component. Studies combining webcam with screen capture should use the screen recording permission component. */
  recordWebcam?: boolean;
  /** Whether participants can pause and resume all active recordings from the header. If present, will override the allow pause recording setting in the uiConfig. */
  allowPauseRecording?: boolean;
  /** Whether or not to capture game controller input into windowEvents. If present, will override the capture gamepad setting in the uiConfig. */
  captureGamepad?: boolean;
  /** Whether to prepend questions with their index (+ 1). This should only be used when all questions are in the same location, e.g. all are in the side bar. If present, will override the enumeration of questions setting in the uiConfig. */
  enumerateQuestions?: boolean;
  /** Whether to show the response dividers. If present, will override the response dividers setting in the uiConfig. */
  responseDividers?: boolean;
  /** Debounce time in milliseconds for automatically tracked window events. If present, will override the window event debounce time setting in the uiConfig. */
  windowEventDebounceTime?: number;
  /** The order of the responses. Defaults to 'fixed'. */
  responseOrder?: 'fixed' | 'random';
  /** The path to the external stylesheet file. */
  stylesheetPath?: string;
  /**  You can set styles here, using React CSSProperties, for example: `{"width": 100}` or `{"width": "50%"}` */
  style?: Styles;
}

/**
 * The MarkdownComponent interface is used to define the properties of a markdown component. The components can be used to render many different things, such as consent forms, instructions, and debriefs. Additionally, you can use the markdown component to render images, videos, and other media, with supporting text. Markdown components can have responses (e.g. in a consent form), or no responses (e.g. in a help text file). Here's an example with no responses for a simple help text file:
 *
 * ```json
 * {
 *   "type": "markdown",
 *   "path": "<study-name>/assets/help.md",
 *   "response": []
 * }
 * ```
 */
export interface MarkdownComponent extends BaseIndividualComponent {
  type: 'markdown';
  /** The path to the markdown file. This should be a relative path from the public folder. */
  path: string;
}

/**
 * The ReactComponent interface is used to define the properties of a react component. This component is used to render react code with certain parameters. These parameters can be used within your react code to render different things.
 *
 * Unlike other types of components, the path for a React component is relative to the `src/public/` folder.
 * Similar to our standard assets, we suggest creating a folder named `src/public/{studyName}/assets` to house all of the React component assets for a particular study.
 * Your React component which you link to in the path must be default exported from its file.
 *
 * React components created this way have a generic prop type passed to the component on render, `<StimulusParams<T>>`, which has the following types.
 *
 * ```ts
 * {
 *   parameters: T;
 *   useTrrack: (options: ConfigureTrrackOptions) => Trrack;
 *   setAnswer: ({ status, answers }: { status: boolean, answers: Record<string, any> }) => void
 * }
 * ```
 *
 * `parameters` is the same object passed in from the ReactComponent type below, allowing you to pass options in from the config to your component.
 * `setAnswer` is a callback function allowing the creator of the ReactComponent to programmatically set the answer. This can be useful if you don't use the default answer interface, and instead have something more unique.
 * Call the `useTrrack` function supplied in `StimulusParams` when the component needs provenance. It creates the Trrack instance and reports apply, undo, redo, and other traversals automatically.
 *
 * So, for example, if I had the following ReactComponent in my config:
 * ```json
 * {
 *   "type": "react-component",
 *   "path": "my_study/CoolComponent.tsx",
 *   "parameters": {
 *     "name": "Zach",
 *     "age": 26
 *   }
 * }
 * ```
 *
 * My react component, CoolComponent.tsx, would exist in src/public/my_study/assets, and look something like this:
 *
 * ```ts
 * export default function CoolComponent({ parameters, setAnswer, useTrrack }: StimulusParams<{name: string, age: number}>) {
 *   // render something
 * }
 * ```
 *
 * For in depth examples, see the following studies, and their associated codebases.
 * https://revisit.dev/study/demo-react-trrack (https://github.com/revisit-studies/study/tree/v3.0.0/src/public/demo-react-trrack/assets)
 * https://revisit.dev/study/example-brush-interactions (https://github.com/revisit-studies/study/tree/v3.0.0/src/public/example-brush-interactions/assets)
 */
export interface ReactComponent extends BaseIndividualComponent {
  type: 'react-component';
  /** The path to the react component. This should be a relative path from the src/public folder. */
  path: string;
}

/**
 * The ImageComponent interface is used to define the properties of an image component. This component is used to render an image with optional styling.
 *
 * For example, to render an image with a path of `path/to/study/assets/image.jpg` and a max width of 50%, you would use the following snippet:
 * ```json
 * {
 *   "type": "image",
 *   "path": "<study-name>/assets/image.jpg",
 *   "style": {
 *     "maxWidth": "50%"
 *   }
 * }
 * ```
 */
export interface ImageComponent extends BaseIndividualComponent {
  type: 'image';
  /** The path to the image. This could be a relative path from the public folder or a url to an external image. */
  path: string;
}

/**
 * The WebsiteComponent interface is used to define the properties of a website component. A WebsiteComponent is used to render an iframe with a website inside of it. This can be used to display an external website or an html file that is located in the public folder.
 * ```json
 * {
 *   "type": "website",
 *   "path": "<study-name>/assets/website.html"
 * }
 * ```
 *
 * To pass a data from the config to the website, you can use the `parameters` field as below:
 *
 * ```json
 * {
 *   "type": "website",
 *   "path": "<study-name>/website.html",
 *   "parameters": {
 *     "barData": [0.32, 0.01, 1.2, 1.3, 0.82, 0.4, 0.3]
 *   },
 *   "response": [
 *     {
 *       "id": "barChart",
 *       "prompt": "Your selected answer:",
 *       "location": "belowStimulus",
 *       "type": "reactive"
 *     }
 *   ]
 * }
 * ```
 * In the `website.html` file, by including `revisit-communicate.js`, you can use the `Revisit.onDataReceive` method to retrieve the data, and `Revisit.postAnswers` to send the user's responses back to the reVISit as shown in the example below:
 *
 * ```html
 * <script src="../../revisitUtilities/revisit-communicate.js"></script>
 * <script>
 * Revisit.onDataReceive((data) => {
 *     const barData = data['barData'];
 *     ...
 *   });

 *   // Call out that 'barChart' needs to match ID in 'response' object
 *   Revisit.postAnswers({ barChart: userAnswer });
 *   </script>
 * ```
 *
 * If the html website implements Trrack provenance tracking, create the instance through `Revisit.createTrrack`. reVISit subscribes before returning the instance and automatically reports apply, undo, redo, and other traversals.
 *
 * ```ts
 * const trrack = Revisit.createTrrack({
 *     initializeTrrack,
 *     initialState,
 *     registry
 *   });
 * ```
 *
 * As an alternative to passing data over `Revisit.onDataReceive`, you can set `templated` to true. The HTML file is then fetched and compiled as a Handlebars template before it is rendered, exactly like a markdown component's file, so `parameters` (and the `{{REVISIT.*}}` data frame and the `lookupAnswers`, `lookupParameters`, and `lookupCorrectAnswer` helpers and their `Rel` forms) can be substituted directly into the markup:
 *
 * ```json
 * {
 *   "type": "website",
 *   "path": "<study-name>/assets/chart.html",
 *   "templated": true,
 *   "parameters": {
 *     "country": "France",
 *     "barData": "[0.32,0.01,1.2]"
 *   }
 * }
 * ```
 *
 * ```html
 * <h1>Capital of {{country}}</h1>
 * <script>
 *   // barData is a pre-serialized JSON string. Triple braces preserve it without HTML escaping.
 *   // Only insert trusted parameters this way, never participant answers.
 *   const barData = {{{barData}}};
 * </script>
 * ```
 *
 * A few things to know about templated websites:
 * - The file is rendered from its compiled contents rather than from its URL, so it is compiled once when the trial loads and is not re-compiled as answers change.
 * - Relative paths inside the file (scripts, stylesheets, images) keep working; reVISit injects a `<base>` tag pointing at the file's folder.
 * - `revisit-communicate.js` keeps working, but the file must reference the shared `revisitUtilities/revisit-communicate.js` rather than an old vendored copy of it.
 * - `templated` is ignored when `path` points at an external website.
 */
export interface WebsiteComponent extends BaseIndividualComponent {
  type: 'website';
  /** The path to the website. This should be a relative path from the public folder or could be an external website. */
  path: string;
  /** The iframe's color scheme. Defaults to the study's color mode. The embedded page must support color schemes. */
  colorMode?: 'light' | 'dark';
  /** Whether the HTML file should be compiled as a Handlebars template before it is rendered, so that `{{parameter}}` placeholders in the file are substituted. Defaults to false. Only applies to HTML files served from the study's public folder; it is ignored for external websites, which cannot be fetched and rewritten. */
  templated?: boolean;
}

/**
 * A QuestionnaireComponent is used to render simple questions that require a response. The main use case of this component type is to ask participants questions when you don't need to render a stimulus. Please note, that even though we're not using a stimulus, the responses still require a `location`. For example this could be used to collect demographic information from a participant using the following snippet:
 *
 * ```json
 * {
 *   "type": "questionnaire",
 *   "response": [
 *     {
 *       "id": "gender",
 *       "prompt": "Gender:",
 *       "location": "belowStimulus",
 *       "type": "checkbox",
 *       "options": ["Man", "Woman", "Genderqueer", "Third-gender", ...]
 *     }
 *   ]
 * }
 * ```
 */
export interface QuestionnaireComponent extends BaseIndividualComponent {
  type: 'questionnaire';
}

/**
 * The VegaComponentPath interface is used to define the properties of a Vega Component. This component is used to render a Vega/Vega-Lite Component with path pointing to your Vega/Vega-Lite specs file.
 *
 * For example, to render a vega based stimuli with a path of `<study-name>/assets/vega.spec.json`, you would use the following snippet:
 * ```json
 * {
 *   "type": "vega",
 *   "path": "<study-name>/assets/vega.spec.json",
 * }
 * ```
 *
 * If you are using Vega, you can use signals with `revisitAnswer` to send the user's responses back to the reVISit. For example, you can use the following snippet in your Vega spec file's signals section:
 * ```json
 * {
 *   "signals": [
 *     {
 *       "name": "revisitAnswer",
 *       "value": {},
 *       "on": [
 *         {
 *           "events": "rect:click",
 *           "update": "{responseId: 'vegaDemoResponse1', response: datum.category}"
 *         }
 *       ]
 *     }
 *   ]
 * }
 * ```
  * In this example, when a user clicks on a rectangle in the Vega chart, the `revisitAnswer` signal is updated with the responseId and response. This signal is then passed to reVISit as the participant's response.
*/
export interface VegaComponentPath extends BaseIndividualComponent {
  type: 'vega';
  /** The path to the vega file. This should be a relative path from the public folder. */
  path: string;
  /** Whether to include vega actions. Defaults to true. */
  withActions?: boolean;
}

/**
 * The VegaComponentConfig interface is used to define the properties of a Vega Component. This component is used to render a Vega/Vega-Lite Component by adding Vega/Vega-Lite specs within the reVISit config itself.
 *
 * To do this, you would use the following snippet:
 * ```json
 * {
 *   "type": "vega",
 *   "config": { ... vega specs here ...}
 * }
 * ```
 *
 * If you are using Vega, you can use signals with `revisitAnswer` to send the user's responses back to the reVISit. For example, you can use the following snippet in your Vega spec's signals section:
 * ```json
 * {
 *   "signals": [
 *     {
 *       "name": "revisitAnswer",
 *       "value": {},
 *       "on": [
 *         {
 *           "events": "rect:click",
 *           "update": "{responseId: 'vegaDemoResponse1', response: datum.category}"
 *         }
 *       ]
 *     }
 *   ]
 * }
 * ```
 * In this example, when a user clicks on a rectangle in the Vega chart, the `revisitAnswer` signal is updated with the responseId and response.
 */
export interface VegaComponentConfig extends BaseIndividualComponent {
  type: 'vega';
  /** The vega or vega-lite configuration. */
  config: object;
  /** Whether to include vega actions. Defaults to true. */
  withActions?: boolean;
}

export type VegaComponent = VegaComponentPath | VegaComponentConfig;

/**
 * The VideoComponent interface is used to define the properties of a video component. This component is used to render a video with optional controls.
 *
 * Set `forceCompletion` to true to prevent participants from moving on until the video has finished playing, for example in training.
 *
 * Both `forceCompletion` and `withTimeline` default to false.
 *
 * For example, to render a training video with a path of `<study-name>/assets/video.mp4`, you would use the following snippet:
 * ```json
 * {
 *   "type": "video",
 *   "path": "<study-name>/assets/video.mp4",
 *   "forceCompletion": true,
 *   "response": []
 * }
 * ```
 */

export interface VideoComponent extends BaseIndividualComponent {
  type: 'video';
  /** The path to the video. This could be a relative path from the public folder or might be a url to an external website. */
  path: string;
  /** Whether participants must reach the end of the video before continuing. Defaults to false. */
  forceCompletion?: boolean;
  /** Whether to show the video timeline. Defaults to false. */
  withTimeline?: boolean;
}

export type IndividualComponent = MarkdownComponent | ReactComponent | ImageComponent | WebsiteComponent | QuestionnaireComponent | VegaComponent | VideoComponent;

/** The DeterministicInterruption interface is used to define an interruption that will be shown at a specific location in the block.
 *
 * For example, if you want to show an interruption after the second component in the block, you would set firstLocation to 2. If you want to show an interruption after every 3 components, you would set spacing to 3. If you want to show an interruption after the second component and then every 3 components, you would set firstLocation to 2 and spacing to 3.
 *
 * The components property is an array of the components that will be inserted at the location specified by firstLocation and spacing. These components should reference components in the StudyConfig.components section of the config.
 *
 * Here's an example of how to use the DeterministicInterruption:
 *
 * ```json
 * {
 *   "order": "fixed",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3",
 *     "component4",
 *     "component5",
 *     "component6"
 *   ],
 *   "interruptions": [
 *     {
 *       "firstLocation": 2,
 *       "spacing": 3,
 *       "components": [
 *         "interruption1",
 *         "interruption2"
 *       ]
 *     }
 *   ]
 * }
 * ```
 *
 * The resulting sequence array could be:
 *
 * ```json
 * [
 *   ["component1", "component2", "interruption1", "component3", "component4", "component5", "interruption2", "component6"],
 *   ["component1", "component2", "interruption1", "component3", "component4", "component5", "interruption2", "component6"],
 *   ["component1", "component2", "interruption1", "component3", "component4", "component5", "interruption2", "component6"],
 *   ...
 * ]
 * ```
*/
export interface DeterministicInterruption {
  /** The Location of the first instance of the interruption. If this is set to 2, the interruption will be shown after the second component (inserted at index 2). */
  firstLocation: number;
  /** The number of components between breaks. */
  spacing: number;
  /** The components that are included in the interruption. These reference components in the StudyConfig.components section of the config. */
  components: (string)[]
}

/** The RandomInterruption interface is used to define an interruption that will be shown randomly in the block.
 *
 * For example, if you want to show a single interruption randomly in the block, you would set `"spacing"` to "random" and `"numInterruptions"` to 1. If you want to show 3 interruptions randomly in the block, you would set `"spacing"` to "random" and `"numInterruptions"` to 3.
 *
 * The components property is an array of the components that will be inserted randomly in the block. These components should reference components in the StudyConfig.components section of the config.
 *
 * Here's an example of how to use the RandomInterruption:
 *
 * ```json
 * {
 *   "order": "fixed",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3",
 *     "component4",
 *     "component5",
 *     "component6"
 *   ],
 *   "interruptions": [
 *     {
 *       "spacing": "random",
 *       "numInterruptions": 3,
 *       "components": [
 *         "interruption1",
 *         "interruption2"
 *       ]
 *     }
 *   ]
 * }
 * ```
 *
 * The resulting sequence array could be:
 *
 * ```json
 * [
 *   ["component1", "interruption1", "interruption2", "component2", "interruption1", "interruption2", "component3", "component4", "component5", "interruption1", "interruption2", "component6"],
 *   ["component1", "interruption1", "interruption2", "component2", "interruption1", "interruption2", "component3", "component4", "interruption1", "interruption2", "component5", "component6"],
 *   ["component1", "component2", "interruption1", "interruption2", "component3", "interruption1", "interruption2", "component4", "component5", "interruption1", "interruption2", "component6"],
 *   ...
 * ]
 * ```
*/
export interface RandomInterruption {
  /** If spacing is set to random, reVISit will add interruptions randomly. These interruptions will not ever be displayed as the first component in the block. */
  spacing: 'random';
  /** The number of times the interruption will be randomly added */
  numInterruptions: number;
  /** The components that are included in the interruption. These reference components in the StudyConfig.components section of the config. */
  components: (string)[];
}

/**  The InterruptionBlock interface is used to define interruptions in a block. These can be used for breaks or attention checks. Interruptions can be deterministic or random. */
export type InterruptionBlock = DeterministicInterruption | RandomInterruption;

/** The IndividualComponentSingleResponseCondition interface is used to define a SkipCondition based on a single answer to a specific component. The skip logic will be checked for every component in the block that has the specified name.
 *
 * :::info
 * If you need to check all instances of a repeated component, you should use the RepeatedComponentBlockCondition.
 * :::
 *
 * For example, if you want to skip to a different component based on a response to a specific component, you would use the IndividualComponentSingleResponseCondition. Here's an example of how to use the IndividualComponentSingleResponseCondition:
 *
 * ```json
 * {
 *   ...
 *   "skip": [
 *     {
 *       "name": "attentionCheck",
 *       "check": "response",
 *       "responseId": "attentionCheckResponse",
 *       "value": "the right answer",
 *       "comparison": "equal",
 *       "to": "end"
 *     }
 *   ]
 *   ...
 * }
 * ```
 *
 * In this example, we assign our skip logic to the component whose ID is "attentionCheck". If the answer given to the response "attentionCheckResponse" is equal to "the right answer", then the user will be redirected to the end of the study. If the response is _not_ equal to "the right answer", then the participant will continue to the next component in the sequence.
*/
export interface IndividualComponentSingleResponseCondition {
  /** The name of the component to check. */
  name: string;
  /** The check we'll perform. */
  check: 'response';
  /** The response id to check. */
  responseId: string;
  /** The value to check. */
  value: string | number;
  /** The comparison to use. */
  comparison: 'equal' | 'notEqual';
  /** The id of the component or block to skip to */
  to: string;
}

/** The IndividualComponentAllResponsesCondition interface is used to define a SkipCondition based on all answers to a specific component. The skip logic will be checked for every component in the block that has the specified name.
 *
 * :::info
 * If you need to check all instances of a repeated component, you should use the RepeatedComponentBlockCondition.
 * :::
 *
 * Here's an example of how to use the IndividualComponentAllResponsesCondition:
 *
 * ```json
 * {
 *   ...
 *   "skip": [
 *     {
 *       "name": "attentionCheck",
 *       "check": "responses",
 *       "to": "end"
 *     }
 *   ]
 *   ...
 * }
 * ```
 *
 * In this example, if all responses to the component with the ID "attentionCheck" are correct, the participant will be redirected to the end of the study. If any response is incorrect, the participant will continue to the next component in the sequence.
 */
export interface IndividualComponentAllResponsesCondition {
  /** The name of the component to check. */
  name: string;
  /** The check we'll perform. */
  check: 'responses';
  /** The id of the component or block to skip to */
  to: string;
}

/** The ComponentBlockCondition interface is used to define a SkipCondition based on the number of correct or incorrect components in a block. All answers on all components in the block are checked.
 *
 * Answers are checked against the correct answers defined in the IndividualComponent's {@link Answer}. If no correct answers are defined, the component is considered correct by default.
 *
 * You might use this if a participant answers two questions in a block incorrectly. Here's an example of how to use the ComponentBlockCondition:
 *
 * ```json
 * {
 *   ...
 *   "skip": [
 *     {
 *       "check": "block",
 *       "condition": "numIncorrect",
 *       "value": 2,
 *       "to": "end"
 *     }
 *   ]
 *   ...
 * }
 * ```
 *
 * In this example, when the number of components with incorrect responses in the block is two, the participant will be redirected to the end of the study. If the number of incorrect responses is less than two, the participant will continue to the next component in the sequence.
 *
 * When the condition is met, the participant will immediately be redirected to the component or block specified in the `"to"` property. If no conditions are met, the participant will continue to the next component in the sequence.
*/
export interface ComponentBlockCondition {
  /** The check we'll perform. */
  check: 'block';
  /** The condition to check. */
  condition: 'numCorrect' | 'numIncorrect';
  /** The number of correct or incorrect responses to check for. */
  value: number;
  /** The id of the component or block to skip to */
  to: string;
}

/** The RepeatedComponentBlockCondition interface is used to define a SkipCondition based on the number of correct or incorrect repeated components. You might use this if you need to check if an attention check was failed multiple times. This is similar to {@link ComponentBlockCondition}, but it only checks a specific repeated component.
 *
 * Here's an example of how to use the RepeatedComponentBlockCondition:
 *
 * ```json
 * {
 *   ...
 *   "skip": [
 *     {
 *       "name": "attentionCheck",
 *       "check": "repeatedComponent",
 *       "condition": "numIncorrect",
 *       "value": 2,
 *       "to": "end"
 *     }
 *   ]
 *   ...
 * }
 * ```
 *
 * In this example, when the number of incorrect responses to the repeated component with the name "attentionCheck" is two, the participant will be redirected to the end of the study. If the number of incorrect responses is less than two, the participant will continue to the next component in the sequence.
*/
export interface RepeatedComponentBlockCondition {
  /** The name of the repeated component to check (e.g. attentionCheck). */
  name: string;
  /** The check we'll perform. */
  check: 'repeatedComponent';
  /** The condition to check. */
  condition: 'numCorrect' | 'numIncorrect';
  /** The number of correct or incorrect responses to check for. */
  value: number;
  /** The id of the component or block to skip to */
  to: string;
}

/** The SkipConditions interface is used to define skip conditions. This is used to skip to a different component/block based on the response to a component or based on the number of correct/incorrect responses in a block. Skip conditions work recursively: if you have a nested block, the parent blocks' skip conditions will be considered when computing the skip logic.
 *
 * Skip conditions are evaluated in the order they are defined in the array. If a condition is met, the participant will be redirected to the component or block specified in the `"to"` property. If no conditions are met, the participant will continue to the next component in the sequence.
 *
 * Skip conditions allow you to jump to a different component or block. If you intend to skip to a block, you should specify a block id in the sequence. If you intend to skip to a component, you should specify a component id. Skipping backwards is not supported. Skipping to a repeated component will skip to the first instance of the component after the component that triggered the skip.
 *
 * Please see the interface definitions for more specific information on the different types of skip conditions.
*/
export type GlobalVariableCondition = { check: 'globalVariable'; variable: string; to: string } & ValueCondition;

export type SkipConditions = (GlobalVariableCondition | IndividualComponentSingleResponseCondition | IndividualComponentAllResponsesCondition | ComponentBlockCondition | RepeatedComponentBlockCondition)[];

/**
 * The DynamicBlock interface is used to define a block where displayed components are controlled by a function. This is useful when you want to generate the sequence based on answers to previous questions or other factors.
 *
 * The functionPath property is a path to the function that generates the components. This should be a relative path from the src/public folder.
 *
 * Here's an example of how to use the DynamicBlock:
 *
 * ```json
 * {
 *   "id": "funcBlock",
 *   "order": "dynamic",
 *   "functionPath": "<study-name>/assets/function.js",
 *   "parameters": {
 *     "param1": "value1",
 *     "param2": "value2"
 *   }
 * }
 * ```
 */
export interface DynamicBlock {
  /** The id of the block. This is used to identify the block in the SkipConditions and is only required if you want to refer to the whole block in the condition.to property. */
  id: string
  /** The type of order. This can be random (pure random), latinSquare (random with some guarantees), or fixed. */
  order: 'dynamic';
  /** The path to the function that generates the components. This should be a relative path from the src/public folder. */
  functionPath: string;
  /** The parameters that are passed to the function. These can be used within your function to render different things. */
  parameters?: Record<string, unknown>;
  /** The conditional property shows the block only when the URL condition matches its `id`. */
  conditional?: boolean;
}

/** The ComponentBlock interface is used to define order properties within the sequence. This is used to define the order of components in a study and the skip logic. It supports random assignment of trials using a pure random assignment and a [latin square](https://en.wikipedia.org/wiki/Latin_square).
 *
 * The pure random assignment is a random assignment with no guarantees. For example, one component _could_ show up in the first position 10 times in a row. However, this situation is unlikely.
 *
 * Here's a snippet that shows how to use the random order:
 *
 * ```json
 * {
 *   "order": "random",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3"
 *   ]
 * }
 * ```
 * This snippet would produce a random order of the components in the sequence array. For example, the resulting sequence array could be :
 *
 * ```json
 * [
 *   ["component2", "component3", "component1"],
 *   ["component1", "component3", "component2"],
 *   ["component3", "component1", "component2"],
 *   ...
 * ]
 * ```
 *
 * The latin square assignment is a random assignment with some guarantees. It ensures that each component is shown an equal number of times in each position. Here's a snippet that shows how to use the latin square order:
 *
 * ```json
 * {
 *   "order": "latinSquare",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3"
 *   ]
 * }
 * ```
 *
 * This snippet would produce a latin square order of the components in the sequence array. Since the latin square guarantees that each component is shown an equal number of times in each position, the resulting sequence array could be:
 *
 * ```json
 * [
 *   ["component1", "component2", "component3"],
 *   ["component2", "component3", "component1"],
 *   ["component3", "component1", "component2"],
 *   ...
 * ]
 * ```
 *
 * The fixed assignment is a fixed assignment of components. This is used when you want to show the components in a specific order. Here's a snippet that shows how to use the fixed order:
 *
 * ```json
 * {
 *   "order": "fixed",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3"
 *   ]
 * }
 * ```
 *
 * This snippet would produce a fixed order of the components in the sequence array. The resulting sequence array would be:
 *
 * ```json
 * [
 *   ["component1", "component2", "component3"],
 *   ["component1", "component2", "component3"],
 *   ["component1", "component2", "component3"],
 *   ...
 * ]
 * ```
 *
 * In addition to the order property, the ComponentBlock interface also includes the `"numSamples"` property. This is used to reduce the number of components shown to a participant. This property respects the order property and the guarantees provided by the order property. For example, if you have three components in the components array and you set `"numSamples"` to 2, you would randomize across the three components while only showing a participant two of them. Here's a snippet that shows how to use the numSamples property:
 *
 * ```json
 * {
 *   "order": "latinSquare",
 *   "components": [
 *     "component1",
 *     "component2",
 *     "component3"
 *   ],
 *   "numSamples": 2
 * }
 * ```
 *
 * This snippet would produce a latin square order of the components in the sequence array. Since the latin square guarantees that each component is shown an equal number of times in each position, the resulting sequence array could be:
 *
 * ```json
 * [
 *   ["component1", "component2"],
 *   ["component2", "component3"],
 *   ["component3", "component1"],
 *   ...
 * ]
 * ```
 *
 * The interruptions property specifies an array of interruptions. These can be used for breaks or attention checks. Interruptions can be deterministic or random. Please see {@link InterruptionBlock} for more specific information.
 *
 * The skip property is used to define skip conditions. This is used to skip to a different component or block based on the response to a component or the number of correct or incorrect responses in a block. Please see {@link SkipConditions} for more specific information.
*/
export type ComponentOrder = 'random' | 'latinSquare' | 'fixed';

export interface ComponentBlock {
  /** The id of the block. This is used to identify the block in the SkipConditions and is only required if you want to refer to the whole block in the condition.to property. */
  id?: string
  /** The type of order. This can be random (pure random), latinSquare (random with some guarantees), or fixed. */
  order: ComponentOrder;
  /** The components that are included in the order. */
  components: (string | ComponentBlock | DynamicBlock | FactorBlock)[];
  /** The number of samples to use for the random assignments. This means you can randomize across 3 components while only showing a participant 2 at a time. */
  numSamples?: number;
  /** The interruptions property specifies an array of interruptions. These can be used for breaks or attention checks.  */
  interruptions?: InterruptionBlock[];
  /** The skip conditions for the block. */
  skip?: SkipConditions;
  /** The conditional property shows the block only when the URL condition matches its `id`. */
  conditional?: boolean;
}

/** A primitive value stored by a factor or used for between-subjects allocation. */
export type FactorPrimitive = string | number | boolean;

/** A parameter value stored in an object-valued factor level. */
export type FactorObjectValue = FactorPrimitive | FactorPrimitive[];

/**
 * A condition whose properties are materialized together as component parameters.
 * Object levels keep related values, such as a caption and its selected items, atomic.
 */
export type FactorObject = Record<string, FactorObjectValue>;

/** A primitive level or an atomic object-valued condition stored by a factor. */
export type FactorValue = FactorPrimitive | FactorObject;

/**
 * A reusable list of factor values with participant-level ordering and optional sampling.
 * The selected order is shared by every reference to the named factor in one sequence.
 */
export interface OrderedFactorValues {
  values: FactorValue[];
  /** How the values are ordered for each participant: `fixed` (the default), `random`, or `latinSquare`. */
  order?: ComponentOrder;
  /** Number of values selected for each participant, taken from the start of the ordered list. Without a `random` or `latinSquare` order, every participant gets the first `numSamples` values. */
  numSamples?: number;
}

/**
 * The `action` of a {@link FactorExpression}. An action creates a new factor from one or more existing factors, which can be names of other factors or inline actions. For a walkthrough of factors, including how to bind them to components and how to vary them between subjects, see [Declarative Study Design using Factors](https://revisit.dev/docs/designing-studies/factors/), and its [Actions](https://revisit.dev/docs/designing-studies/factors/#actions) section for an overview of each action.
 *
 * Every factor resolves to a list of **conditions**. Each condition is a set of named parameters, such as `{ "color": "RED", "congruence": "neutral" }`. By default, each parameter is named after the factor it came from. A level that is an object adds each of its keys as a parameter instead. A {@link FactorBlock} creates one copy of its components for each condition, and the components read the parameters as templates, such as `{{color}}`.
 *
 * | Action | Fields | Result | Details and examples |
 * | --- | --- | --- | --- |
 * | `cross` | `factors`, optional `as` | Every combination of the levels (Cartesian product) | {@link FactorCombinationExpression} |
 * | `zip` | `factors`, optional `as` | The levels paired by position | {@link FactorCombinationExpression} |
 * | `concat` | `factors` | The conditions of each factor, in order | {@link FactorConcatExpression} |
 * | `repeat` | `factors`, `numRepeats` | The conditions repeated `numRepeats` times | {@link FactorRepeatExpression} |
 * | `sample` | `factors`, `numSamples`, `samplingStrategy` | `numSamples` random conditions for each participant | {@link FactorSampleExpression} |
 * | `keep` | `factor`, `condition` or `items` | Only the matching conditions | {@link FactorKeepExpression} |
 * | `remove` | `factor`, `condition` or `items` | Every condition except the matching ones | {@link FactorRemoveExpression} |
 *
 * For an example that nests several actions, see {@link FactorExpression}.
 *
 * ## Example
 *
 * The Stroop test crosses a color factor with a congruence factor:
 *
 * ```json
 * "factors": {
 *   "color": ["RED", "GREEN", "BLUE"],
 *   "congruence": ["neutral", "incongruent"],
 *   "stroopConditions": {
 *     "action": "cross",
 *     "factors": ["color", "congruence"]
 *   }
 * }
 * ```
 *
 * This results in 3 × 2 = 6 conditions, one for each combination of color and congruence:
 *
 * ```json
 * [
 *   { "color": "RED", "congruence": "neutral" },
 *   { "color": "RED", "congruence": "incongruent" },
 *   { "color": "GREEN", "congruence": "neutral" },
 *   { "color": "GREEN", "congruence": "incongruent" },
 *   { "color": "BLUE", "congruence": "neutral" },
 *   { "color": "BLUE", "congruence": "incongruent" }
 * ]
 * ```
 */
export type FactorAction = 'cross' | 'zip' | 'concat' | 'keep' | 'remove' | 'sample' | 'repeat';

/** A named factor reference or another inline factor expression. */
export type FactorOption = string | FactorExpression;

/**
 * Combines one or more factors with `"action": "cross"` or `"action": "zip"`. See {@link FactorAction} for the other actions, and the factors guide on [cross](https://revisit.dev/docs/designing-studies/factors/#action-cross), [zip](https://revisit.dev/docs/designing-studies/factors/#action-zip), and [naming output parameters](https://revisit.dev/docs/designing-studies/factors/#naming-output-parameters).
 *
 * ## Cross
 *
 * `cross` creates the [Cartesian product](https://en.wikipedia.org/wiki/Cartesian_product) of its factors: one condition for every combination of their levels. For example, with `"color": ["RED", "GREEN", "BLUE"]` and `"congruence": ["neutral", "incongruent"]`:
 *
 * ```json
 * "stroopConditions": {
 *   "action": "cross",
 *   "factors": ["color", "congruence"]
 * }
 * ```
 *
 * results in 3 × 2 = 6 conditions:
 *
 * ```json
 * [
 *   { "color": "RED", "congruence": "neutral" },
 *   { "color": "RED", "congruence": "incongruent" },
 *   { "color": "GREEN", "congruence": "neutral" },
 *   { "color": "GREEN", "congruence": "incongruent" },
 *   { "color": "BLUE", "congruence": "neutral" },
 *   { "color": "BLUE", "congruence": "incongruent" }
 * ]
 * ```
 *
 * ## Zip
 *
 * `zip` pairs the levels of its factors by position. For example, a zip over `"f1": ["x", "y", "z"]` and `"f2": ["1", "2", "3"]`:
 *
 * ```json
 * "paired": {
 *   "action": "zip",
 *   "factors": ["f1", "f2"]
 * }
 * ```
 *
 * results in three conditions:
 *
 * ```json
 * [
 *   { "f1": "x", "f2": "1" },
 *   { "f1": "y", "f2": "2" },
 *   { "f1": "z", "f2": "3" }
 * ]
 * ```
 *
 * If the factors have different lengths, ReVISit stops after the shortest one and shows a parser warning.
 *
 * ## Naming Output Parameters
 *
 * The optional `as` array renames the output parameters, with one name per input factor. Each input that `as` renames must give a single parameter. When you combine a factor with itself, `as` gives the parameters readable names. Without it, they are numbered, so crossing `color` with itself gives conditions such as `{ "color_0": "RED", "color_1": "GREEN" }`. With `as`:
 *
 * ```json
 * "allPairs": {
 *   "action": "cross",
 *   "factors": ["color", "color"],
 *   "as": ["word", "inkColor"]
 * }
 * ```
 *
 * results in 3 × 3 = 9 conditions, from `{ "word": "RED", "inkColor": "RED" }` to `{ "word": "BLUE", "inkColor": "BLUE" }`. A `zip` of `color` with itself gives the congruent Stroop pairs, where the word and ink color always match:
 *
 * ```json
 * "congruentPairs": {
 *   "action": "zip",
 *   "factors": ["color", "color"],
 *   "as": ["word", "inkColor"]
 * }
 * ```
 *
 * ```json
 * [
 *   { "word": "RED", "inkColor": "RED" },
 *   { "word": "GREEN", "inkColor": "GREEN" },
 *   { "word": "BLUE", "inkColor": "BLUE" }
 * ]
 * ```
 */
export interface FactorCombinationExpression {
  /** `cross` for every combination of levels, or `zip` to pair levels by position. */
  action: 'cross' | 'zip';
  /** The factors to combine: names of factors or inline actions. */
  factors: FactorOption[];
  /** Optional output parameter names, one for each input factor. */
  as?: string[];
}

/**
 * Concatenates the conditions of one or more factors in order (`"action": "concat"`). See {@link FactorAction} for the other actions, and the [factors guide](https://revisit.dev/docs/designing-studies/factors/#action-concat) for more context.
 *
 * For example, given these factors:
 *
 * ```json
 * "factors": {
 *   "f1": ["x", "y", "z"],
 *   "f2": ["a", "b", "c"],
 *   "joined": {
 *     "action": "concat",
 *     "factors": ["f1", "f2"]
 *   }
 * }
 * ```
 *
 * `joined` results in these conditions:
 *
 * ```json
 * [
 *   { "f1": "x" },
 *   { "f1": "y" },
 *   { "f1": "z" },
 *   { "f2": "a" },
 *   { "f2": "b" },
 *   { "f2": "c" }
 * ]
 * ```
 *
 * Each condition keeps its original parameter names; `concat` does not rename them to the new factor's name. To join trials that were built separately, such as congruent and incongruent Stroop trials, see the example in {@link FactorExpression}.
 */
export interface FactorConcatExpression {
  action: 'concat';
  /** The factors to concatenate, in order: names of factors or inline actions. */
  factors: FactorOption[];
}

/**
 * Randomly selects `numSamples` conditions from its factors for each participant (`"action": "sample"`). If there is more than one factor, their conditions are concatenated first, as with `concat`. See {@link FactorAction} for the other actions, and the [factors guide](https://revisit.dev/docs/designing-studies/factors/#action-sample) for more context.
 *
 * `samplingStrategy` sets whether a condition can be selected more than once:
 *
 * - `withoutReplacement`: each condition is selected at most once.
 * - `withReplacement`: a condition can be selected more than once.
 *
 * For example, this selects three of the six incongruent Stroop pairs (see {@link FactorRemoveExpression}) for each participant:
 *
 * ```json
 * "sampledIncongruent": {
 *   "action": "sample",
 *   "factors": ["incongruentPairs"],
 *   "numSamples": 3,
 *   "samplingStrategy": "withoutReplacement"
 * }
 * ```
 *
 * One participant might get:
 *
 * ```json
 * [
 *   { "word": "RED", "inkColor": "BLUE" },
 *   { "word": "RED", "inkColor": "GREEN" },
 *   { "word": "BLUE", "inkColor": "RED" }
 * ]
 * ```
 *
 * The sampler runs once for each participant. Thus, within one participant's sequence, every use of the same named factor (here `sampledIncongruent`) gets the same selection. To show the selection in random order, set `"order": "random"` on the {@link FactorBlock}.
 *
 * The selection is made from the conditions eligible for the participant's between-subjects assignment. A block that narrows those conditions differently, for example through an `as` alias named after a between-subjects factor or through components that belong to one group, draws its own selection.
 */
export interface FactorSampleExpression {
  action: 'sample';
  /** The factors to sample from: names of factors or inline actions. */
  factors: FactorOption[];
  /** Whether selected conditions may repeat. */
  samplingStrategy: 'withoutReplacement' | 'withReplacement';
  /**
   * Number of conditions randomly selected for each participant.
   * @asType integer
   * @minimum 1
   */
  numSamples: number;
}

/**
 * Repeats the conditions of its factors `numRepeats` times (`"action": "repeat"`). If there is more than one factor, their conditions are concatenated first, as with `concat`, and then the whole list is repeated. See {@link FactorAction} for the other actions, and the [factors guide](https://revisit.dev/docs/designing-studies/factors/#action-repeat) for more context.
 *
 * For example, with `"color": ["RED", "GREEN", "BLUE"]`:
 *
 * ```json
 * "colorTwice": {
 *   "action": "repeat",
 *   "factors": ["color"],
 *   "numRepeats": 2
 * }
 * ```
 *
 * results in 3 × 2 = 6 conditions:
 *
 * ```json
 * [
 *   { "color": "RED" },
 *   { "color": "GREEN" },
 *   { "color": "BLUE" },
 *   { "color": "RED" },
 *   { "color": "GREEN" },
 *   { "color": "BLUE" }
 * ]
 * ```
 *
 * The repeats stay in this order. To shuffle the trials, set `order` on the {@link FactorBlock}.
 */
export interface FactorRepeatExpression {
  action: 'repeat';
  /** The factors to repeat: names of factors or inline actions. */
  factors: FactorOption[];
  /**
   * Number of times the concatenated condition sequence is repeated.
   * @asType integer
   * @minimum 1
   */
  numRepeats: number;
}

/** The fields shared by {@link FactorKeepExpression} and {@link FactorRemoveExpression}. Give exactly one of `condition` or `items`. */
export interface FactorKeepRemoveExpressionBase {
  /** The factor to filter: the name of a factor or an inline action. */
  factor: FactorOption;
  /** Parameter values to match. A condition matches if it has every listed parameter with the same value; parameters that are not listed can have any value. */
  condition?: FactorObject;
  /** Complete conditions to match, as a list or as another factor whose conditions are used. A condition matches only if all of its parameters equal one of the items. An item that uses the parameter names from before an `as` rename is matched against the condition's original values instead. */
  items?: FactorObject[] | FactorOption;
}

/**
 * Retains only the matching conditions of an existing factor (`"action": "keep"`). {@link FactorRemoveExpression} does the opposite. See {@link FactorAction} for the other actions, and the [factors guide](https://revisit.dev/docs/designing-studies/factors/#actions-keep-and-remove) for more context.
 *
 * The factor to filter is given in `factor`. Select the conditions to keep with exactly one of:
 *
 * - `condition`: an object of parameter values. A condition matches if it has every listed parameter with the same value. Parameters that are not listed can have any value.
 * - `items`: a list of complete conditions, or another factor whose conditions are used. A condition matches only if all of its parameters equal one of the items. An item that uses the parameter names from before an `as` rename is matched against the condition's original values instead.
 *
 * These examples filter the nine Stroop pairs from `allPairs` (see {@link FactorCombinationExpression}):
 *
 * ```json
 * "allPairs": {
 *   "action": "cross",
 *   "factors": ["color", "color"],
 *   "as": ["word", "inkColor"]
 * }
 * ```
 *
 * Keep every pair where the word is RED:
 *
 * ```json
 * "redWord": {
 *   "action": "keep",
 *   "factor": "allPairs",
 *   "condition": { "word": "RED" }
 * }
 * ```
 *
 * ```json
 * [
 *   { "word": "RED", "inkColor": "RED" },
 *   { "word": "RED", "inkColor": "GREEN" },
 *   { "word": "RED", "inkColor": "BLUE" }
 * ]
 * ```
 *
 * Keep two specific pairs:
 *
 * ```json
 * "swappedPairs": {
 *   "action": "keep",
 *   "factor": "allPairs",
 *   "items": [
 *     { "word": "RED", "inkColor": "BLUE" },
 *     { "word": "BLUE", "inkColor": "RED" }
 *   ]
 * }
 * ```
 *
 * ```json
 * [
 *   { "word": "RED", "inkColor": "BLUE" },
 *   { "word": "BLUE", "inkColor": "RED" }
 * ]
 * ```
 */
export interface FactorKeepExpression extends FactorKeepRemoveExpressionBase {
  action: 'keep';
}

/**
 * Filters the matching conditions out of an existing factor (`"action": "remove"`). Conditions are selected the same way as for {@link FactorKeepExpression}, with either `condition` or `items`. See {@link FactorAction} for the other actions, and the [factors guide](https://revisit.dev/docs/designing-studies/factors/#actions-keep-and-remove) for more context.
 *
 * For example, the incongruent Stroop pairs are every pair of colors except those where the word and ink color match. Take every pair with `cross`, then remove the matching pairs, which a `zip` builds:
 *
 * ```json
 * "allPairs": {
 *   "action": "cross",
 *   "factors": ["color", "color"],
 *   "as": ["word", "inkColor"]
 * },
 * "incongruentPairs": {
 *   "action": "remove",
 *   "factor": "allPairs",
 *   "items": {
 *     "action": "zip",
 *     "factors": ["color", "color"],
 *     "as": ["word", "inkColor"]
 *   }
 * }
 * ```
 *
 * With `"color": ["RED", "GREEN", "BLUE"]`, `incongruentPairs` results in 9 − 3 = 6 conditions:
 *
 * ```json
 * [
 *   { "word": "RED", "inkColor": "GREEN" },
 *   { "word": "RED", "inkColor": "BLUE" },
 *   { "word": "GREEN", "inkColor": "RED" },
 *   { "word": "GREEN", "inkColor": "BLUE" },
 *   { "word": "BLUE", "inkColor": "RED" },
 *   { "word": "BLUE", "inkColor": "GREEN" }
 * ]
 * ```
 */
export interface FactorRemoveExpression extends FactorKeepRemoveExpressionBase {
  action: 'remove';
}

/**
 * A factor created by an action on other factors. The `action` field chooses the operation; see {@link FactorAction} for the list of actions, and the factors guide on [nesting](https://revisit.dev/docs/designing-studies/factors/#nesting) and [binding factors to components](https://revisit.dev/docs/designing-studies/factors/#binding-factors-to-components).
 *
 * The factors given to an action can be names of other factors or inline actions, so actions can be nested. For example, this Stroop test shows every congruent pair and three sampled incongruent pairs, and shows each of them twice:
 *
 * ```json
 * "factors": {
 *   "color": ["RED", "GREEN", "BLUE"],
 *   "congruentPairs": {
 *     "action": "zip",
 *     "factors": ["color", "color"],
 *     "as": ["word", "inkColor"]
 *   },
 *   "incongruentPairs": {
 *     "action": "remove",
 *     "factor": {
 *       "action": "cross",
 *       "factors": ["color", "color"],
 *       "as": ["word", "inkColor"]
 *     },
 *     "items": "congruentPairs"
 *   },
 *   "stroopTrials": {
 *     "action": "repeat",
 *     "numRepeats": 2,
 *     "factors": [{
 *       "action": "concat",
 *       "factors": [
 *         "congruentPairs",
 *         {
 *           "action": "sample",
 *           "factors": ["incongruentPairs"],
 *           "numSamples": 3,
 *           "samplingStrategy": "withoutReplacement"
 *         }
 *       ]
 *     }]
 *   }
 * },
 * "sequence": {
 *   "order": "fixed",
 *   "components": [
 *     {
 *       "type": "factor",
 *       "id": "stroop",
 *       "factor": "stroopTrials",
 *       "components": "stroopTrial",
 *       "order": "random"
 *     }
 *   ]
 * }
 * ```
 *
 * Each participant sees 12 trials in random order: the 3 congruent pairs and the same 3 sampled incongruent pairs, twice each. The `stroopTrial` component reads each trial's values as `{{word}}` and `{{inkColor}}`.
 */
export type FactorExpression = FactorCombinationExpression
  | FactorConcatExpression
  | FactorKeepExpression
  | FactorRemoveExpression
  | FactorSampleExpression
  | FactorRepeatExpression;

/** A named factor definition: explicit levels, ordered levels, or an expression over other factors. */
export type Factor = FactorValue[] | OrderedFactorValues | FactorExpression;

/** Materialize components for each condition selected from a factor. See [Binding Factors to Components](https://revisit.dev/docs/designing-studies/factors/#binding-factors-to-components) in the factors guide. */
export interface FactorBlock {
  type: 'factor';
  id: string;
  /** Named factor or inline factor expression to materialize at this sequence location. */
  factor: FactorOption;
  /** One or more base components materialized for every factor condition. Names may include factor parameter templates. */
  components: string | string[];
  /** How the generated trials are ordered: `fixed` (the default), `random`, or `latinSquare`. `latinSquare` is not available when the factor is sampled or ordered for each participant, such as a `sample`, or a `values` list with a `random` or `latinSquare` order or with `numSamples`. Use `random` instead, or counterbalance in the factor itself with `{ "values": [...], "order": "latinSquare", "numSamples": n }`. */
  order?: ComponentOrder;
  interruptions?: InterruptionBlock[];
  skip?: SkipConditions;
  conditional?: boolean;
}

/** An InheritedComponent is a component that inherits properties from a baseComponent. This is used to avoid repeating properties in components. This also means that components in the baseComponents object can be partially defined, while components in the components object can inherit from them and must be fully defined and include all properties (after potentially merging with a base component). */
export type InheritedComponent = (Partial<IndividualComponent> & { baseComponent: string })

/** The baseComponents is an optional set of components which can help template other components. For example, suppose you have a single HTML file that you want to display to the user several times. Instead of having the same component twice in the `components` list, you can have a single baseComponent with all the information that the two HTML components will share. A great example is showing the same HTML component but with two different questions;

   * Using baseComponents:

 * ```json
 * "baseComponents": {
 *   "my-image-component": {
 *     "instructionLocation": "sidebar",
 *     "nextButtonLocation": "sidebar",
 *     "path": "<study-name>/assets/my-image.jpg",
 *     "response": [
 *       {
 *         "id": "my-image-id",
 *         "options": ["Europe", "Japan", "USA"],
 *         "prompt": "Your Selected Answer:",
 *         "type": "dropdown"
 *       }
 *     ],
 *     "type": "image"
 *   }
 * }
 * ```
 * In the above code snippet, we have a single base component which holds the information about the type of component, the path to the image, and the response (which is a dropdown containing three choices). Any component which contains the `"baseComponent":"my-image-component"` key-value pair will inherit each of these properties. Thus, if we have three different questions which have the same choices and are concerning the same image, we can define our components like below:
 * ```json
 * "components": {
 *   "q1": {
 *     "baseComponent": "my-image-component",
 *     "description": "Choosing section with largest GDP",
 *     "instruction": "Which region has the largest GDP?"
 *   },
 *   "q2": {
 *     "baseComponent": "my-image-component",
 *     "description": "Choosing section with lowest GDP",
 *     "instruction": "Which region has the lowest GDP?"
 *   },
 *   "q3": {
 *     "baseComponent": "my-image-component",
 *     "description": "Choosing section with highest exports of Wheat",
 *     "instruction": "Which region had the most Wheat exported in 2022?"
 *   }
 * }
 * ```
  */
export type BaseComponents = Record<string, Partial<IndividualComponent>>;

/**
 * The StudyConfig interface is used to define the properties of a study configuration. This is a JSON object with four main components: the StudyMetadata, the UIConfig, the Components, and the Sequence. Below is the general template that should be followed when constructing a Study configuration file.
 * ```json
 * {
 *   "$schema": "https://raw.githubusercontent.com/revisit-studies/study/v3.0.0/src/parser/StudyConfigSchema.json",
 *   "studyMetadata": {
 *     ...
 *   },
 *   "uiConfig": {
 *     ...
 *   },
 *   "components": {
 *     ...
 *   },
 *   "sequence": {
 *     ...
 *   }
 * }
 * ```

 * :::info
 * For information about each of the individual pieces of the study configuration file, you can visit the documentation for each one individually.
 * :::
 *
 * The `$schema` line is used to verify the schema. If you're using VSCode (or other similar IDEs), including this line will allow for autocomplete and helpful suggestions when writing the study configuration.
 */
export interface StudyConfig {
  /** Participant-wide values committed with accepted trial submissions. */
  globalVariables?: GlobalVariableDeclarations;
  /** A required json schema property. This should point to the github link for the version of the schema you would like. The `$schema` line is used to verify the schema. If you're using VSCode (or other similar IDEs), including this line will allow for autocomplete and helpful suggestions when writing the study configuration. See examples for more information */
  $schema: string;
  /** The metadata for the study. This is used to identify the study and version in the data file. */
  studyMetadata: StudyMetadata;
  /** The UI configuration for the study. This is used to configure the UI of the app. */
  uiConfig: UIConfig;
  /** The study rules for the study. This is used to configure study constraints such as browsers, device sizes, etc. */
  studyRules?: StudyRules;
  /** A list of libraries that are used in the study. This is used to import external libraries into the study. Library names are valid namespaces to be used later. */
  importedLibraries?: string[];
  /** The base components that are used in the study. These components can be used to template other components. See {@link BaseComponents} for more information. */
  baseComponents?: BaseComponents;
  /** The components that are used in the study. They must be fully defined here with all properties. Some properties may be inherited from baseComponents. */
  components: Record<string, IndividualComponent | InheritedComponent>
  /** Primitive factor levels and reusable derived factor definitions that can be referenced from the sequence. */
  factors?: Record<string, Factor>;
  /** Primitive factor names assigned once per participant and passed to every component as global parameters. */
  betweenSubjects?: string[];
  sequence: ComponentBlock | DynamicBlock | FactorBlock;
}

/**  LibraryConfig is used to define the properties of a library configuration. This is a JSON object with three main components: baseComponents, components, and the sequences. Libraries are useful for defining components and sequences of these components that are to be reused across multiple studies. We (the reVISit team) provide several libraries that can be used in your study configurations. Check the public/libraries folder in the reVISit-studies repository for available libraries. We also plan to accept community contributions for libraries. If you have a library that you think would be useful for others, please reach out to us. We would love to include it in our repository.
 *
 * Below is the general template that should be followed when constructing a Library configuration file.
 *
 * ```json
 * {
 *   "$schema": "https://raw.githubusercontent.com/revisit-studies/study/v3.0.0/src/parser/LibraryConfigSchema.json",
 *   "baseComponents": {
 *     // BaseComponents here are defined exactly as is in the StudyConfig
 *   },
 *   "components": {
 *     // Components here are defined exactly as is in the StudyConfig
 *   },
 *   "sequences": {
 *     // Sequences here are defined as "key": "value" pairs where the key is the name of the sequence and the value is a ComponentBlock, just like in the StudyConfig
 *   }
 * }
 * ```
 */
export interface LibraryConfig {
  /** A required json schema property. This should point to the github link for the version of the schema you would like. The `$schema` line is used to verify the schema. If you're using VSCode (or other similar IDEs), including this line will allow for autocomplete and helpful suggestions when writing the study configuration. See examples for more information */
  $schema: string;
  /** A description of the library. */
  description: string;
  /** The components that are used in the study. They must be fully defined here with all properties. Some properties may be inherited from baseComponents. */
  components: Record<string, IndividualComponent | InheritedComponent>
  /** The order of the components in the study. This might include some randomness. */
  sequences: Record<string, StudyConfig['sequence']>;
  /** Additional description of the library. It accepts markdown formatting. */
  additionalDescription?: string;
  /** The reference to the paper where the content of the library is based on. */
  reference?: string;
  /** The DOI of the paper where the content of the library is based on. */
  doi?: string;
  /** The external link to the paper/website where the content of the library is based on. */
  externalLink?: string;
  /** The base components that are used in the study. These components can be used to template other components. See {@link BaseComponents} for more information. */
  baseComponents?: BaseComponents;
}

export type ErrorWarningCategory = 'invalid-config' | 'invalid-library-config' | 'undefined-library' | 'undefined-base-component' | 'undefined-component' | 'sequence-validation' | 'response-validation' | 'skip-validation' | 'unused-component' | 'disabled-sidebar' | 'empty-sidebar' | 'default-contact-email' | 'default-firebase-config' | 'default-supabase-config' | 'local-storage-deployment';

/**
 * @ignore
 * Helper error type to make reading the error messages easier
 */
export type ParserErrorWarning = {
  instancePath: string;
  message: string;
  params: object;
  category: ErrorWarningCategory;
}

/**
 * @ignore
 * Helper type to write the study config with with errors key
 */
export type ParsedConfig<T> = T & {
  errors: ParserErrorWarning[]
  warnings: ParserErrorWarning[]
  gradingWarnings?: ParserErrorWarning[]
}

/**
 * @ignore
 * Helper type to avoid writing Type | undefined | null
 */
export type Nullable<T> = T | undefined | null;

/**
 * @ignore
 * Helper type to get the value of a type
 */
export type ValueOf<T> = T[keyof T];

/**
 * @ignore
 * Helper type to make reading derived union and intersection types easier.
 * Purely aesthetic
 */
export type Prettify<T> = {
  [K in keyof T]: T[K];

} & {};
