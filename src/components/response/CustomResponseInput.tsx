import { CustomResponse, JsonValue } from '../../parser/types';
import { ResourceNotFound } from '../../ResourceNotFound';
import { useStudyConfig } from '../../store/hooks/useStudyConfig';
import { CustomResponseField } from '../../store/types';
import { ErrorBoundary } from '../../controllers/ErrorBoundary';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { getCustomResponseModule } from './customResponseModules';
import { useStudyModules } from '../../utils/studyModules';

export function CustomResponseInput({
  response,
  disabled,
  value,
  error,
  index,
  enumerateQuestions,
  field,
}: {
  response: CustomResponse;
  disabled: boolean;
  value: JsonValue | null;
  error?: string;
  index: number;
  enumerateQuestions: boolean;
  field: CustomResponseField;
}) {
  const studyConfig = useStudyConfig();
  const isAnalysis = useIsAnalysis();
  useStudyModules();
  const ResponseComponent = getCustomResponseModule(response)?.default || null;

  if (!ResponseComponent) {
    return <ResourceNotFound email={studyConfig.uiConfig.contactEmail} path={response.path} />;
  }

  return (
    <ErrorBoundary>
      <ResponseComponent
        response={response}
        parameters={response.parameters}
        value={value}
        error={error}
        disabled={disabled}
        isAnalysis={isAnalysis}
        index={index}
        enumerateQuestions={enumerateQuestions}
        field={field}
      />
    </ErrorBoundary>
  );
}
