import React, { useState } from 'react';
import {
  Group, Card, Text, Title, Grid, Badge, RingProgress, ActionIcon, Collapse,
} from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { SequenceAssignment } from '../../../storage/engines/types';
import { ParticipantStatus } from '../../../storage/participantStatus';
import { ProgressHeatmap } from './ProgressHeatmap';
import { participantColors, participantForeground } from '../../../utils/colors';

interface ParticipantSectionProps {
  title: string;
  status: ParticipantStatus;
  participants: Array<{
    assignment: SequenceAssignment;
    progress: number;
    status: ParticipantStatus;
  }>;
  showProgressHeatmap?: boolean;
  showDynamicBadge?: boolean;
  progressValue: (assignment: SequenceAssignment, progress: number) => number;
  progressLabel: React.ComponentType<{ assignment: SequenceAssignment; progress: number; color: string }>;
}

export function ParticipantSection({
  title,
  status,
  participants,
  showProgressHeatmap = false,
  showDynamicBadge = false,
  progressValue,
  progressLabel,
}: ParticipantSectionProps) {
  const color = participantColors[status];
  const [isOpen, setIsOpen] = useState(true);

  return (
    <>
      <Group gap="xs" style={{ cursor: 'pointer' }} onClick={() => setIsOpen(!isOpen)}>
        <ActionIcon
          variant="subtle"
          color={color}
          c={color}
          size="sm"
        >
          {isOpen ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
        </ActionIcon>
        <Title order={5} c={color}>
          {title}
          {' '}
          (
          {participants.length}
          )
        </Title>
      </Group>
      <Collapse expanded={isOpen}>
        {participants.length > 0 && (
          <Grid mt="xs">
            {participants.map(({ assignment, progress }, index) => (
              <Grid.Col span={12} key={assignment.participantId || `${title.toLowerCase()}-${index}`}>
                <Card shadow="sm" padding="sm" radius="md" withBorder>
                  <Group justify="space-between" align="center">
                    <div>
                      <Group gap="xs" align="center">
                        <Text fw={500} size="sm">
                          Participant:
                          {' '}
                          {assignment.participantId || `#${index + 1}`}
                        </Text>
                        {showDynamicBadge && assignment.isDynamic && (
                          <Badge size="xs" color="cyan" variant="light">
                            DYNAMIC
                          </Badge>
                        )}
                      </Group>

                      <Text size="xs" c="dimmed">
                        Started:
                        {' '}
                        {new Date(assignment.createdTime).toLocaleString()}
                      </Text>
                    </div>

                    {showProgressHeatmap && (
                      <ProgressHeatmap
                        total={assignment.total}
                        answered={assignment.answered}
                        isDynamic={assignment.isDynamic}
                      />
                    )}

                    <RingProgress
                      size={60}
                      thickness={6}
                      sections={[{
                        value: progressValue(assignment, progress),
                        color: participantForeground(status),
                      }]}
                      label={React.createElement(progressLabel, { assignment, progress, color })}
                    />
                  </Group>
                </Card>
              </Grid.Col>
            ))}
          </Grid>
        )}
      </Collapse>
    </>
  );
}
