# Reference Documentation

## General reVISit

- [GlobalConfig](interfaces/GlobalConfig.md) — The GlobalConfig is used to generate the list of available studies in the UI.

## Data Formats

- [ParticipantData](interfaces/ParticipantData.md) – The ParticipantData is a JSON object that includes data for a participant in your study. This is how the data is stored in the database and how it will download with the JSON downloader.
- [StoredAnswer](interfaces/StoredAnswer.md) - The StoredAnswer object is a data structure describing the participant's interaction with an individual component. It is used by ParticipantData to store individual answers.

## reVISit Spec

- [StudyConfig](interfaces/StudyConfig.md) – The StudyConfig interface is used to define the properties of a study configuration. This is a JSON object with four main components: the StudyMetadata, the UIConfig, the Components, and the Sequence.
- [StudyMetadata](interfaces/StudyMetadata.md) – A top-level property of the `StudyConfig`. The study metadata defines elements such as the study title, authors, and description.
- [UIConfig](interfaces/UIConfig.md) – A top-level property of the `StudyConfig`, defining the appearance of the study.

For other components of the reVISit spec see [Components](#components) and [Sequencing](#sequencing)

## Components

Components contain study-specific content. See the [How does it Work](https://revisit.dev/docs/getting-started/how-does-it-work) guide for an introduction.

The different component types:
- [ImageComponent](interfaces/ImageComponent.md)
- [MarkdownComponent](interfaces/MarkdownComponent.md)
- [QuestionnaireComponent](interfaces/QuestionnaireComponent.md)
- [ReactComponent](interfaces/ReactComponent.md)
- [VegaComponent](type-aliases/VegaComponent.md)
- [VideoComponent](interfaces/VideoComponent.md)
- [WebsiteComponent](interfaces/WebsiteComponent.md)

## Responses

Responses allow study designers to collect responses from participants. Responses are included on administrative forms, such as consent or training, but most importantly as a response to a stimulus.

- [Response](type-aliases/Response.md)
- [ReactiveResponse](interfaces/ReactiveResponse.md)
- [Answer](interfaces/Answer.md)

### Form Elements

Responses are provided as form elements. See the [example](https://revisit.dev/study/demo-form-elements/) and the [example-source](https://github.com/revisit-studies/study/blob/main/public/demo-form-elements/config.json)

ReVISit supports the following form elements:

The BaseResponse contains generic fields that all form elements share:
- [BaseResponse](interfaces/BaseResponse.md)

You can ask for text responses:
- [LongTextResponse](interfaces/LongTextResponse.md)
- [ShortTextResponse](interfaces/ShortTextResponse.md)

Numerical responses via fields or sliders:
- [NumericalResponse](interfaces/NumericalResponse.md)
- [SliderResponse](interfaces/SliderResponse.md)

Choices of items via checkboxes, drop-downs, or buttons:
- [CheckboxResponse](interfaces/CheckboxResponse.md)
- [RadioResponse](interfaces/RadioResponse.md)
- [DropdownResponse](interfaces/DropdownResponse.md)
- [ButtonsResponse](interfaces/ButtonsResponse.md)

Likert-style rating scales:
- [LikertResponse](interfaces/LikertResponse.md)

Matrix-style options that can be used for numerical or categorical responses:
- [MatrixResponse](type-aliases/MatrixResponse.md)

You can specify numerical and textual responses through those interfaces:
- [NumberOption](interfaces/NumberOption.md)
- [StringOption](interfaces/StringOption.md)

Ranking-style options that let participants order or compare items:
- [RankingResponse](type-aliases/RankingResponse.md)

There is also a response that doesn't actually take a response, which is useful when you want to show some text in the middle of a form:
- [TextOnlyResponse](interfaces/TextOnlyResponse.md)

## Sequencing

Sequencing determines the order in which components appear.

- [ComponentBlock](interfaces/ComponentBlock.md) — The ComponentBlock interface is used to define order properties within the sequence.
- [DynamicBlock](interfaces/DynamicBlock.md) — The DynamicBlock interface is used to dynamically define the sequence of components based on previous responses or other factors.

### Factors

Declare reusable conditions in `StudyConfig.factors`, then use a factor block in the sequence to materialize components for those conditions. Factors are study configuration, not a mutable participant store.

- [Factor](type-aliases/Factor.md) — The supported forms of a factor definition.
- [OrderedFactorValues](interfaces/OrderedFactorValues.md) — Explicit levels with participant-level ordering and sampling.
- [FactorBlock](interfaces/FactorBlock.md) — The sequence block that uses a factor.
- [FactorAction](type-aliases/FactorAction.md) — An overview of each factor action, with links to details and examples.
- [FactorExpression](type-aliases/FactorExpression.md) — Factor operations, including combinations, filtering, sampling, and repetition. Its linked interfaces document the fields for each operation.
- [StudyConfig.betweenSubjects](interfaces/StudyConfig.md#betweensubjects) — Participant-level condition assignment.

These are the JSON configuration types. The ReVISitPy `PermuteFactors` reference describes a Python helper; it is not the definition of `StudyConfig.factors`.

## HTML Component API

- [Revisit.postAnswers](documents/Revisit.postAnswers.md) — Send answers from an embedded HTML stimulus, including payload format, replacement behavior, and restoration when navigating back.

## Sequence Interruptions and Skipping

Interruptions augment the sequence with components that are inserted either randomly or deterministically. These might be for breaks or attention checks.

- [DeterministicInterruption](interfaces/DeterministicInterruption.md)
- [RandomInterruption](interfaces/RandomInterruption.md)
- [InterruptionBlock](type-aliases/InterruptionBlock.md)

Skip conditions enable the participant to jump through the sequence if a certain condition is met.

- [SkipConditions](type-aliases/SkipConditions.md)
- [ComponentBlockCondition](interfaces/ComponentBlockCondition.md)
- [IndividualComponentAllResponsesCondition](interfaces/IndividualComponentAllResponsesCondition.md)
- [IndividualComponentSingleResponseCondition](interfaces/IndividualComponentSingleResponseCondition.md)
- [RepeatedComponentBlockCondition](interfaces/RepeatedComponentBlockCondition.md)
