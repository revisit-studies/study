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

const ICON_SIZE = 14;

const STATUS_BADGES: Record<ParticipantStatus, { color: string; Icon: typeof IconCheck }> = {
  completed: { color: 'green', Icon: IconCheck },
  inProgress: { color: 'orange', Icon: IconProgress },
  rejected: { color: 'red', Icon: IconX },
  timedOut: { color: 'yellow', Icon: IconClockOff },
  completedLate: { color: 'grape', Icon: IconCheck },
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
        const { color, Icon } = STATUS_BADGES[status];
        return (
          <Tooltip key={status} label={PARTICIPANT_STATUS_LABELS[status]}>
            <Badge variant="light" color={color} c="var(--mantine-color-text)" leftSection={<Icon width={ICON_SIZE} height={ICON_SIZE} style={{ paddingTop: 1 }} aria-hidden />} pb={1}>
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
