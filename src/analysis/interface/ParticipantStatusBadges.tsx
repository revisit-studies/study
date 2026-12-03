import {
  Tooltip, Badge, Flex, VisuallyHidden,
} from '@mantine/core';
import {
  IconCheck, IconClockOff, IconProgress, IconX,
} from '@tabler/icons-react';
import { ParticipantCounts } from '../types';
import {
  PARTICIPANT_STATUSES, PARTICIPANT_STATUS_LABELS, ParticipantStatus,
} from '../../storage/participantStatus';
import { participantColors } from '../../utils/colors';

const ICON_SIZE = 14;

const STATUS_ICONS: Record<ParticipantStatus, typeof IconCheck> = {
  completed: IconCheck,
  inProgress: IconProgress,
  rejected: IconX,
  timedOut: IconClockOff,
  completedLate: IconCheck,
};

type ParticipantStatusBadgesProps = Omit<ParticipantCounts, 'total'> & {
  showTimeoutStatuses?: boolean;
};

export function ParticipantStatusBadges({ showTimeoutStatuses = false, ...counts }: ParticipantStatusBadgesProps) {
  return (
    <Flex ml={4} gap={4}>
      {PARTICIPANT_STATUSES.filter((status) => (
        showTimeoutStatuses || (status !== 'timedOut' && status !== 'completedLate')
      )).map((status) => {
        const Icon = STATUS_ICONS[status];
        const color = participantColors[status];
        return (
          <Tooltip key={status} label={PARTICIPANT_STATUS_LABELS[status]}>
            <Badge variant="light" color={color} c={color} leftSection={<Icon width={ICON_SIZE} height={ICON_SIZE} style={{ paddingTop: 1 }} aria-hidden />} pb={1}>
              {/* The icon and tooltip are visual only, so name the status for screen readers. */}
              <VisuallyHidden>{`${PARTICIPANT_STATUS_LABELS[status]}: `}</VisuallyHidden>
              {counts[status]}
            </Badge>
          </Tooltip>
        );
      })}
    </Flex>
  );
}
