import {
  Box, Flex, Image, Select, Title, Space, AppShell, Button, Text, ActionIcon, Tooltip, Menu,
} from '@mantine/core';

import {
  Link, matchPath, useLocation, useNavigate, useParams,
} from 'react-router';

import {
  IconListCheck, IconSettings, IconMoon, IconSun,
} from '@tabler/icons-react';
import { PREFIX } from '../../utils/Prefix';
import { getRevisitWordmarkUrl } from '../../utils/studyLogo';
import { useAppColorMode } from '../../components/AppThemeProvider';
import { useLandingPreferences } from '../../utils/landingPreferences';

const STUDY_SCHEMA_VERSION_REGEX = /\/study\/(v\d+\.\d+\.\d+)\//;

export function AppHeader({
  studyIds,
  selectedStudyId,
  studyHref,
  studyConfigs,
}: {
  studyIds: string[];
  selectedStudyId?: string;
  studyHref?: string;
  studyConfigs?: Record<string, { $schema?: unknown } | null>;
}) {
  const navigate = useNavigate();
  const { studyId } = useParams();
  const location = useLocation();
  const { colorMode, toggleColorMode } = useAppColorMode();
  const colorModeLabel = colorMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  const selectorData = studyIds.map((id) => ({ value: id, label: id })).sort((a, b) => a.label.localeCompare(b.label));
  const revisitVersion = studyIds
    .map((id) => {
      const schema = studyConfigs?.[id]?.$schema;
      return typeof schema === 'string' ? schema.match(STUDY_SCHEMA_VERSION_REGEX)?.[1] : undefined;
    })
    .filter((version): version is string => version !== undefined)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];

  const inAnalysis = matchPath('/analysis/*', location.pathname) !== null;
  const showThemeToggle = ['/', '/settings', '/login'].some((path) => matchPath(path, location.pathname)) || inAnalysis;
  // The tutorial/test toggles only affect the landing page, so only offer them there.
  const onLandingPage = matchPath('/', location.pathname) !== null;
  const {
    showTutorials, setShowTutorials, showTests, setShowTests,
  } = useLandingPreferences();

  return (
    <AppShell.Header p="md">
      <Flex align="center" gap="md" h="100%">
        <Box style={{ flex: '1 1 auto', minWidth: 0 }}>
          <Flex component={Link} to="/" aria-label="reVISit home" align="center" style={{ color: 'inherit', textDecoration: 'none', minWidth: 0 }}>
            <Image
              w={40}
              src={getRevisitWordmarkUrl(colorMode)}
              alt="Revisit Logo"
              style={{ flexShrink: 0 }}
            />
            <Space w="md" />
            <Title
              order={4}
              style={{
                flex: 1,
                minWidth: 0,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {inAnalysis ? 'ReVISit Analytics Platform' : 'ReVISit Studies'}
            </Title>
          </Flex>
        </Box>

        <Box style={{ flex: 1, minWidth: 0 }} />

        <Box style={{ flexShrink: 0 }}>
          <Flex
            align="center"
            justify="flex-end"
            direction="row"
          >
            {/* First in the right-aligned group: it appears once study configs load, and only the spacer gives way. */}
            {revisitVersion && <Text c="dimmed" size="sm" mr="sm">{`reVISit ${revisitVersion}`}</Text>}
            {inAnalysis && (
              <>
                <Select
                  allowDeselect={false}
                  placeholder="Select Study"
                  data={selectorData}
                  value={selectedStudyId ?? studyId}
                  onChange={(value) => navigate(`/analysis/stats/${value}`)}
                  mr={16}
                />
                <Button component="a" href={studyHref ?? `${PREFIX}${studyId}`} target="_blank" leftSection={<IconListCheck />} mr="sm">
                  Go to Study
                </Button>
              </>
            )}

            {showThemeToggle && (
              <Tooltip label={colorModeLabel}>
                <ActionIcon aria-label={colorModeLabel} variant="default" size="lg" mr="sm" onClick={toggleColorMode}>
                  {colorMode === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
                </ActionIcon>
              </Tooltip>
            )}
            <Menu position="bottom-end" shadow="md" withinPortal closeOnItemClick={false}>
              <Menu.Target>
                <ActionIcon aria-label="Settings menu" variant="subtle" color="gray" size="lg">
                  <IconSettings />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {onLandingPage && (
                  <>
                    <Menu.Label>Landing page</Menu.Label>
                    {/* Checkbox items expose their state to assistive technology without nesting a second control. */}
                    <Menu.CheckboxItem checked={showTutorials} onChange={setShowTutorials}>
                      Show tutorials
                    </Menu.CheckboxItem>
                    <Menu.CheckboxItem checked={showTests} onChange={setShowTests}>
                      Show tests
                    </Menu.CheckboxItem>
                    <Menu.Divider />
                  </>
                )}
                <Menu.Item component={Link} to="/settings" closeMenuOnClick leftSection={<IconSettings size={14} />}>
                  Settings
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Flex>
        </Box>
      </Flex>
    </AppShell.Header>
  );
}
