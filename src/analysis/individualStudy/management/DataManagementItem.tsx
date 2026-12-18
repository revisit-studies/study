import {
  Text, LoadingOverlay, Box, Title, Flex, Modal, TextInput, Button, Tooltip, Space, Table,
} from '@mantine/core';
import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { IconTrashX, IconRefresh, IconPencil } from '@tabler/icons-react';
import { openConfirmModal } from '@mantine/modals';
import { useStorageEngine } from '../../../storage/storageEngineHooks';
import { showNotification, RevisitNotification } from '../../../utils/notifications';
import { DownloadButtons } from '../../../components/downloader/DownloadButtons';
import { ActionResponse, SnapshotDocContent } from '../../../storage/engines/types';
import { ParticipantDataWithStatus } from '../../../storage/types';
import {
  SnapshotParticipantCounts,
  calculateSnapshotParticipantCounts,
} from '../../../storage/engines/utils/snapshotParticipantCounts';

type SnapshotAction =
  | { type: 'create', archive: boolean }
  | { type: 'rename', snapshot: string, newName: string }
  | { type: 'restore', snapshot: string }
  | { type: 'deleteSnapshot', snapshot: string }
  | { type: 'deleteLive' };

function getSnapshotStudyId(snapshotKey: string) {
  return snapshotKey.slice(snapshotKey.indexOf('-') + 1);
}

function getSnapshotDateKey(snapshotName: string): string | null {
  const regex = /-snapshot-(.+)$/;
  const match = snapshotName.match(regex);

  return match?.[1] ?? null;
}

function getDateFromSnapshotName(snapshotName: string): string | null {
  return getSnapshotDateKey(snapshotName)?.replace('T', ' ') ?? null;
}

function compareSnapshotsByDate(
  [leftKey]: [string, SnapshotDocContent[string]],
  [rightKey]: [string, SnapshotDocContent[string]],
) {
  const leftDate = getSnapshotDateKey(leftKey);
  const rightDate = getSnapshotDateKey(rightKey);

  if (!leftDate && !rightDate) {
    return leftKey.localeCompare(rightKey);
  }
  if (!leftDate) {
    return 1;
  }
  if (!rightDate) {
    return -1;
  }

  return rightDate.localeCompare(leftDate);
}

export function DataManagementItem({ studyId, refresh }: { studyId: string, refresh: () => Promise<ParticipantDataWithStatus[]> }) {
  const [modalArchiveOpened, setModalArchiveOpened] = useState<boolean>(false);
  const [modalDeleteSnapshotOpened, setModalDeleteSnapshotOpened] = useState<boolean>(false);
  const [modalRenameSnapshotOpened, setModalRenameSnapshotOpened] = useState<boolean>(false);
  const [modalDeleteLiveOpened, setModalDeleteLiveOpened] = useState<boolean>(false);

  const [currentSnapshot, setCurrentSnapshot] = useState<string>('');

  const [snapshots, setSnapshots] = useState<SnapshotDocContent>({});

  const [deleteValue, setDeleteValue] = useState<string>('');
  const [renameValue, setRenameValue] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [snapshotListLoading, setSnapshotListLoading] = useState<boolean>(false);
  const [snapshotCountStatus, setSnapshotCountStatus] = useState<Record<string, 'loading' | 'failed'>>({});
  const snapshotCountBackfills = useRef(new Set<string>());
  const snapshotCountBackfillQueue = useRef(Promise.resolve());
  const snapshotCountBackfillGeneration = useRef(0);

  const { storageEngine } = useStorageEngine();

  // Used to fetch archived datasets
  const refreshSnapshots = useCallback(async () => {
    if (!storageEngine) {
      return;
    }
    setSnapshotListLoading(true);
    try {
      setSnapshots(await storageEngine.getSnapshots(studyId));
    } catch (error) {
      console.error('Failed to refresh snapshots', error);
    } finally {
      setSnapshotListLoading(false);
    }
  }, [storageEngine, studyId]);

  useEffect(() => {
    refreshSnapshots();
  }, [refreshSnapshots]);

  useEffect(() => () => {
    snapshotCountBackfillGeneration.current += 1;
  }, []);

  useEffect(() => {
    snapshotCountBackfillGeneration.current += 1;
    snapshotCountBackfills.current.clear();
    setSnapshotCountStatus({});
  }, [storageEngine, studyId]);

  useEffect(() => {
    if (!storageEngine) {
      return undefined;
    }

    const backfillGeneration = snapshotCountBackfillGeneration.current;

    Object.entries(snapshots).forEach(([snapshotKey, snapshotItem]) => {
      if (snapshotItem.participantCounts || snapshotCountBackfills.current.has(snapshotKey)) {
        return;
      }

      snapshotCountBackfills.current.add(snapshotKey);
      setSnapshotCountStatus((previous) => ({ ...previous, [snapshotKey]: 'loading' }));

      snapshotCountBackfillQueue.current = snapshotCountBackfillQueue.current
        .catch(() => undefined)
        .then(async () => {
          if (snapshotCountBackfillGeneration.current !== backfillGeneration) {
            return;
          }

          const participants = await storageEngine.getAllParticipantsData(getSnapshotStudyId(snapshotKey));
          const participantCounts = calculateSnapshotParticipantCounts(participants);

          if (snapshotCountBackfillGeneration.current !== backfillGeneration) {
            return;
          }

          await storageEngine.updateSnapshotParticipantCounts(studyId, snapshotKey, participantCounts);

          if (snapshotCountBackfillGeneration.current !== backfillGeneration) {
            return;
          }

          setSnapshots((previousSnapshots) => {
            if (!previousSnapshots[snapshotKey]) {
              return previousSnapshots;
            }

            return {
              ...previousSnapshots,
              [snapshotKey]: {
                ...previousSnapshots[snapshotKey],
                participantCounts,
              },
            };
          });
          setSnapshotCountStatus((previous) => {
            const remaining = { ...previous };
            delete remaining[snapshotKey];
            return remaining;
          });
        })
        .catch((error) => {
          console.error(`Failed to backfill participant counts for snapshot ${snapshotKey}:`, error);
          if (snapshotCountBackfillGeneration.current !== backfillGeneration) {
            return;
          }
          snapshotCountBackfills.current.delete(snapshotKey);
          setSnapshotCountStatus((previous) => ({ ...previous, [snapshotKey]: 'failed' }));
        });
    });

    return undefined;
  }, [snapshots, storageEngine, studyId]);

  if (!storageEngine) {
    return null;
  }

  // Strongly-typed action dispatcher
  const snapshotAction = async (action: SnapshotAction) => {
    setLoading(true);
    let response: ActionResponse;

    switch (action.type) {
      case 'create':
        response = await storageEngine.createSnapshot(studyId, action.archive);
        break;
      case 'rename':
        response = await storageEngine.renameSnapshot(action.snapshot, action.newName, studyId);
        break;
      case 'restore':
        response = await storageEngine.restoreSnapshot(studyId, action.snapshot);
        break;
      case 'deleteSnapshot':
        response = await storageEngine.removeSnapshotOrLive(action.snapshot, studyId);
        break;
      case 'deleteLive':
        response = await storageEngine.removeSnapshotOrLive(studyId, studyId);
        break;
      default:
        setLoading(false);
        throw new Error('Unknown action');
    }

    if (response.status === 'SUCCESS') {
      response.notifications?.forEach((notification: RevisitNotification) => showNotification(notification));
      await refreshSnapshots();
      setLoading(false);
      await refresh().catch((error: unknown) => console.error('Failed to refresh participants after snapshot action', error));
    } else {
      showNotification({ title: response.error.title, message: response.error.message, color: 'red' });
      // An archive or restore may publish a backup or change live data before failing.
      if (action.type === 'restore' || (action.type === 'create' && action.archive)) {
        await Promise.all([
          refreshSnapshots(),
          refresh().catch((error: unknown) => console.error('Failed to refresh participants after snapshot action', error)),
        ]);
      }
      setLoading(false);
    }
  };

  // Handlers
  const handleCreateSnapshot = () => snapshotAction({ type: 'create', archive: false });
  const handleArchiveData = () => { setDeleteValue(''); setModalArchiveOpened(false); snapshotAction({ type: 'create', archive: true }); };
  const handleRenameSnapshot = () => { setModalRenameSnapshotOpened(false); snapshotAction({ type: 'rename', snapshot: currentSnapshot, newName: renameValue }); };
  const handleRestoreSnapshot = (snapshot: string) => snapshotAction({ type: 'restore', snapshot });
  const handleDeleteSnapshot = () => { setDeleteValue(''); setModalDeleteSnapshotOpened(false); snapshotAction({ type: 'deleteSnapshot', snapshot: currentSnapshot }); };
  const handleDeleteLive = () => { setDeleteValue(''); setModalDeleteLiveOpened(false); snapshotAction({ type: 'deleteLive' }); };

  const openCreateSnapshotModal = () => openConfirmModal({
    title: 'Create a Snapshot',
    children: (
      <Text mb={30}>This will create a snapshot of the live database without impacting the live data.</Text>
    ),
    labels: { confirm: 'Create', cancel: 'Cancel' },
    // confirmProps: { color: 'blue' },
    cancelProps: { variant: 'subtle', color: 'dark' },
    onCancel: () => { },
    onConfirm: () => handleCreateSnapshot(),
  });

  const openRestoreSnapshotModal = (snapshot: string) => openConfirmModal({
    title: 'Restore Snapshot',
    children: (
      <Text mb={30}>Restoring this snapshot will perform 2 actions. First, we will create a snapshot of the current live database, then we will restore the selected snapshot into the live database.</Text>
    ),
    labels: { confirm: 'Restore', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    cancelProps: { variant: 'subtle', color: 'dark' },
    onCancel: () => { },
    onConfirm: () => handleRestoreSnapshot(snapshot),
  });

  const fetchParticipants = async (snapshotName: string) => (
    await storageEngine.getAllParticipantsData(getSnapshotStudyId(snapshotName))
  );

  const renderParticipantCount = (
    snapshotKey: string,
    participantCounts: SnapshotParticipantCounts | undefined,
    countKey: keyof SnapshotParticipantCounts,
  ) => {
    if (participantCounts) {
      // Snapshots taken before auto-timeouts existed have no timed-out counts.
      return participantCounts[countKey] ?? 0;
    }

    if (snapshotCountStatus[snapshotKey] === 'failed') {
      return 'Unavailable';
    }

    return 'Loading...';
  };

  return (
    <>
      <Title order={4} mb="sm">Data Management</Title>
      <LoadingOverlay visible={loading} />
      <Text mb="xs">
        Snapshots save your data, but restoring snapshots only works if your reVISit config, your components, and the reVISit version are still compatible with the data you collected.
        Make sure to also backup your data, for example, to your local computer regularly.
      </Text>

      <Flex justify="space-between" align="center">
        <Box style={{ width: '90%' }}>
          <Title order={5}>Create a Snapshot</Title>
          <Text>
            This will create a snapshot of the live
            {' '}
            <Text span fw={700}>{studyId}</Text>
            {' '}
            database. It will
            {' '}
            <Text span fw={700} fs="italic">not</Text>
            {' '}
            remove this data from the live database. The current study data can be restored from a snapshot at any time.
          </Text>
        </Box>

        <Tooltip label="Create a snapshot">
          <Button onClick={openCreateSnapshotModal} ml="xs">
            Snapshot
          </Button>
        </Tooltip>
      </Flex>

      <Space h="sm" />

      <Flex justify="space-between" align="center">
        <Box style={{ width: '90%' }}>
          <Title order={5}>Archive Data</Title>
          <Text>
            This will create a snapshot of the live
            {' '}
            <Text span fw={700}>{studyId}</Text>
            {' '}
            database. It will then remove this data from the live database. The current study data can be restored from a snapshot at any time.
          </Text>
        </Box>

        <Tooltip label="Snapshot and Delete Data">
          <Button color="red" onClick={() => setModalArchiveOpened(true)} ml="xs">
            Archive
          </Button>
        </Tooltip>
      </Flex>

      <Space h="sm" />

      <Flex justify="space-between" align="center">
        <Box style={{ width: '90%' }}>
          <Title order={5}>Delete Data</Title>
          <Text>
            This will delete the live
            {' '}
            <Text span fw={700}>{studyId}</Text>
            {' '}
            database. Since this does not create a snapshot the data will be permanently deleted and cannot be restored.
          </Text>
        </Box>

        <Tooltip label="Delete Data">
          <Button color="red" onClick={() => setModalDeleteLiveOpened(true)} ml="xs">
            Delete
          </Button>
        </Tooltip>
      </Flex>

      <Space h="sm" />

      <Flex direction="column">
        <Box style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }} mb="xs" pb="sm">
          <Title order={5}>Snapshots</Title>
        </Box>

        {/* Position relative keeps the loading overlay only on the list */}
        <Box style={{ position: 'relative' }}>
          <LoadingOverlay visible={snapshotListLoading} />
          {Object.keys(snapshots).length > 0
            ? (
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Snapshot Name</Table.Th>
                    <Table.Th>Date Created</Table.Th>
                    <Table.Th>Completed</Table.Th>
                    <Table.Th>In Progress</Table.Th>
                    <Table.Th>Rejected</Table.Th>
                    <Table.Th>Timed Out</Table.Th>
                    <Table.Th>Completed Late</Table.Th>
                    <Table.Th>Actions</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {Object.entries(snapshots).sort(compareSnapshotsByDate).map(
                    ([key, snapshotItem]) => (
                      <Table.Tr key={key}>
                        <Table.Td>{snapshotItem.name}</Table.Td>
                        <Table.Td>{getDateFromSnapshotName(key)}</Table.Td>
                        <Table.Td>{renderParticipantCount(key, snapshotItem.participantCounts, 'completed')}</Table.Td>
                        <Table.Td>{renderParticipantCount(key, snapshotItem.participantCounts, 'inProgress')}</Table.Td>
                        <Table.Td>{renderParticipantCount(key, snapshotItem.participantCounts, 'rejected')}</Table.Td>
                        <Table.Td>{renderParticipantCount(key, snapshotItem.participantCounts, 'timedOut')}</Table.Td>
                        <Table.Td>{renderParticipantCount(key, snapshotItem.participantCounts, 'completedLate')}</Table.Td>
                        <Table.Td>
                          <Flex>
                            <Tooltip label="Rename">
                              <Button
                                aria-label={`Rename snapshot ${snapshotItem.name}`}
                                color="green"
                                variant="light"
                                px={4}
                                style={{ margin: '0px 5px' }}
                                onClick={() => { setModalRenameSnapshotOpened(true); setCurrentSnapshot(key); }}
                              >
                                <IconPencil />
                              </Button>
                            </Tooltip>
                            <Tooltip label="Restore Snapshot">
                              <Button
                                aria-label={`Restore snapshot ${snapshotItem.name}`}
                                color="blue"
                                variant="light"
                                px={4}
                                style={{ margin: '0px 5px' }}
                                onClick={() => { openRestoreSnapshotModal(key); }}
                              >
                                <IconRefresh />
                              </Button>
                            </Tooltip>

                            <Tooltip label="Delete Snapshot">
                              <Button
                                aria-label={`Delete snapshot ${snapshotItem.name}`}
                                color="red"
                                px={4}
                                variant="light"
                                style={{ margin: '0px 10px 0px 5px' }}
                                onClick={() => { setModalDeleteSnapshotOpened(true); setCurrentSnapshot(key); }}
                              >
                                <IconTrashX />
                              </Button>
                            </Tooltip>
                            <DownloadButtons visibleParticipants={() => fetchParticipants(key)} studyId={studyId} gap="10px" fileName={snapshotItem.name} />
                          </Flex>
                        </Table.Td>
                      </Table.Tr>
                    ),
                  )}
                </Table.Tbody>
              </Table>
            )
            : <Text>No snapshots.</Text>}
        </Box>
      </Flex>

      <Modal
        opened={modalArchiveOpened}
        onClose={() => { setModalArchiveOpened(false); setDeleteValue(''); }}
        title={<Text>Archive Data</Text>}
      >
        <Text mb="sm">This will create a snapshot of the live database and remove the data from the live database.</Text>

        <TextInput
          label="To archive this data, please enter the name of the study."
          placeholder={studyId}
          onChange={(event) => setDeleteValue(event.target.value)}
        />

        <Flex mt="sm" justify="right">
          <Button mr={5} variant="subtle" color="dark" onClick={() => { setModalArchiveOpened(false); setDeleteValue(''); }}>
            Cancel
          </Button>
          <Button color="red" onClick={handleArchiveData} disabled={deleteValue !== studyId}>
            Archive
          </Button>
        </Flex>
      </Modal>

      <Modal
        opened={modalDeleteSnapshotOpened}
        onClose={() => { setModalDeleteSnapshotOpened(false); setDeleteValue(''); }}
        title={<Text>Delete Snapshot</Text>}
      >
        <Text mb="sm">
          This will permanently remove this snapshot. This action is
          {' '}
          <Text span fw={700}>irreversible</Text>
          .
        </Text>

        <TextInput
          label="To delete this snapshot, please enter the name of the study."
          placeholder={studyId}
          onChange={(event) => setDeleteValue(event.target.value)}
        />

        <Flex mt="sm" justify="right">
          <Button mr={5} variant="subtle" color="dark" onClick={() => { setModalDeleteSnapshotOpened(false); setDeleteValue(''); }}>
            Cancel
          </Button>
          <Button color="red" onClick={handleDeleteSnapshot} disabled={deleteValue !== studyId}>
            Delete
          </Button>
        </Flex>
      </Modal>

      <Modal
        opened={modalRenameSnapshotOpened}
        onClose={() => { setModalRenameSnapshotOpened(false); setRenameValue(''); }}
        title={<Text>Rename Snapshot</Text>}
      >
        <TextInput
          label="Enter the new name of the snapshot."
          placeholder={currentSnapshot}
          onChange={(event) => setRenameValue(event.target.value)}
        />

        <Flex mt="sm" justify="right">
          <Button mr={5} variant="subtle" color="dark" onClick={() => { setModalRenameSnapshotOpened(false); setRenameValue(''); }}>
            Cancel
          </Button>
          <Button color="green" onClick={handleRenameSnapshot} disabled={!renameValue || renameValue.length === 0}>
            Rename
          </Button>
        </Flex>
      </Modal>

      <Modal
        opened={modalDeleteLiveOpened}
        onClose={() => { setModalDeleteLiveOpened(false); setDeleteValue(''); }}
        title={<Text>Delete Live Data</Text>}
      >
        <Text mb="sm">
          This will permanently delete the live
          {' '}
          <Text span fw={700}>{studyId}</Text>
          {' '}
          data. This action is
          {' '}
          <Text span fw={700}>irreversible</Text>
          . Please consider using archive data to create a snapshot of the live data before deleting.
        </Text>

        <TextInput
          label="To delete this live data, please enter the name of the study."
          placeholder={studyId}
          onChange={(event) => setDeleteValue(event.target.value)}
        />

        <Flex mt="sm" justify="right">
          <Button mr={5} variant="subtle" color="dark" onClick={() => { setModalDeleteLiveOpened(false); setDeleteValue(''); }}>
            Cancel
          </Button>
          <Button color="red" onClick={handleDeleteLive} disabled={deleteValue !== studyId}>
            Delete
          </Button>
        </Flex>
      </Modal>
    </>
  );
}
