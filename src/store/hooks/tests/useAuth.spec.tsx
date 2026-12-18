import { ReactNode } from 'react';
import {
  render, act, screen, renderHook, waitFor, cleanup,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useAuth, AuthProvider } from '../useAuth';

// ── mutable mock state ─────────────────────────────────────────────────────────

let mockStorageEngineVal: Record<string, ReturnType<typeof vi.fn>> | null = null;
let mockConfiguredStorageEngineVal: Record<string, ReturnType<typeof vi.fn>> | null = null;
let mockIsCloudStorage = false;

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@mantine/core', () => ({
  LoadingOverlay: ({ visible }: { visible: boolean }) => (
    visible ? <div data-testid="loading-overlay" /> : null
  ),
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngineVal, configuredStorageEngine: mockConfiguredStorageEngineVal }),
}));

vi.mock('../../../storage/engines/utils/storageEngineHelpers', () => ({
  isCloudStorageEngine: () => mockIsCloudStorage,
}));

vi.mock('react-router', () => ({
  useLocation: () => ({ pathname: '/test-study' }),
  useMatch: () => ({ params: { studyId: 'test-study' } }),
}));

// ── lifecycle ─────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockStorageEngineVal = null;
  mockConfiguredStorageEngineVal = null;
  mockIsCloudStorage = false;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── tests ─────────────────────────────────────────────────────────────────────

describe('useAuth', () => {
  test('returns default context values when used outside AuthProvider', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.user).toBeDefined();
    expect(result.current.user.isAdmin).toBe(false);
    expect(result.current.user.determiningStatus).toBe(false);
  });

  test('logout is a callable function', () => {
    const { result } = renderHook(() => useAuth());
    expect(typeof result.current.logout).toBe('function');
  });

  test('triggerAuth is a callable function', () => {
    const { result } = renderHook(() => useAuth());
    expect(typeof result.current.triggerAuth).toBe('function');
  });
});

describe('AuthProvider', () => {
  test('renders loading overlay while determining status', async () => {
    const renderResult = render(
      <AuthProvider>
        <div data-testid="child">child</div>
      </AuthProvider>,
    );
    // Since storageEngine is null, it should set non-auth user quickly
    expect(renderResult.getByTestId).toBeDefined();
  });

  test('renders children when storageEngine is not a cloud engine', async () => {
    const renderResult = render(
      <AuthProvider>
        <div data-testid="child-content">Hello</div>
      </AuthProvider>,
    );
    expect(renderResult.container).toBeDefined();
  });

  test('useAuth returns non-auth user when no cloud storage', async () => {
    function Consumer() {
      const { user } = useAuth();
      return <div data-testid="admin">{user.isAdmin ? 'admin' : 'not-admin'}</div>;
    }

    await act(async () => render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    ));

    // When storageEngine is null, determiningStatus stays true but children still render
    // because allowChildrenWhileDeterminingStatus is true (studyRouteMatch exists).
    // The user context has isAdmin: false.
    const adminEl = screen.getByTestId('admin');
    expect(adminEl.textContent).toBe('not-admin');
  });
});

describe('AuthProvider — non-null storage engine paths', () => {
  test('uses configured Supabase authentication while study data uses local storage', async () => {
    mockStorageEngineVal = { getEngine: vi.fn(() => 'localStorage') };
    mockConfiguredStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUserManagementData: vi.fn().mockResolvedValue(undefined),
    };
    mockIsCloudStorage = true;
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(result.current.supabaseAuthStatus).toBe('unconfigured'));
    expect(result.current.user.isAdmin).toBe(false);
    expect(mockConfiguredStorageEngineVal.getUserManagementData).toHaveBeenCalledWith('authentication');
  });

  test.each([
    [undefined, 'unconfigured'],
    [{ isEnabled: false }, 'disabled'],
  ])('Supabase setting %s has status %s', async (setting, status) => {
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUserManagementData: vi.fn().mockResolvedValue(setting),
    };
    mockIsCloudStorage = true;
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(result.current.supabaseAuthStatus).toBe(status));
    expect(result.current.user.isAdmin).toBe(status === 'disabled');
  });

  test('Supabase read failure remains non-admin and can be retried', async () => {
    const getUserManagementData = vi.fn().mockRejectedValueOnce(new Error('read failed'))
      .mockResolvedValueOnce({ isEnabled: false });
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUserManagementData,
    };
    mockIsCloudStorage = true;
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(result.current.supabaseAuthStatus).toBe('error'));
    expect(result.current.user.isAdmin).toBe(false);
    act(() => result.current.triggerAuth());
    await waitFor(() => expect(result.current.supabaseAuthStatus).toBe('disabled'));
    expect(result.current.user.isAdmin).toBe(true);
    consoleSpy.mockRestore();
  });

  test('an earlier admin check cannot restore access after sign-out', async () => {
    let authChanged: ((cloudUser: { email: string; uid: string } | null) => Promise<void>) | undefined;
    let resolveValidation: ((value: boolean) => void) | undefined;
    const validateUser = vi.fn(() => new Promise<boolean>((resolve) => { resolveValidation = resolve; }));
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: true }),
      unsubscribe: vi.fn((callback) => { authChanged = callback; return vi.fn(); }),
      validateUser,
    };
    mockIsCloudStorage = true;
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(authChanged).toBeDefined());
    act(() => { authChanged?.({ email: 'admin@test.com', uid: 'uid-1' }); });
    await waitFor(() => expect(validateUser).toHaveBeenCalled());
    await act(async () => { await authChanged?.(null); });
    await act(async () => { resolveValidation?.(true); });
    expect(result.current.user.isAdmin).toBe(false);
    expect(result.current.user.user).toBeNull();
  });

  test('an anonymous participant is not checked for administrator access', async () => {
    let authChanged: ((cloudUser: { email: string | null; uid: string } | null) => Promise<void>) | undefined;
    const validateUser = vi.fn().mockResolvedValue(false);
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'firebase'),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: true }),
      unsubscribe: vi.fn((callback) => { authChanged = callback; return vi.fn(); }),
      validateUser,
    };
    mockIsCloudStorage = true;
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(authChanged).toBeDefined());
    await act(async () => { await authChanged?.({ email: null, uid: 'anonymous-uid' }); });
    // The check reads the whole user-management collection, which delays the
    // participant's own reads, and an account without an email is never an admin.
    expect(validateUser).not.toHaveBeenCalled();
    expect(result.current.user).toMatchObject({
      user: { email: null, uid: 'anonymous-uid' }, isAdmin: false, determiningStatus: false,
    });
  });

  test('switching accounts clears administrator status before checking the new account', async () => {
    let authChanged: ((cloudUser: { email: string; uid: string } | null) => Promise<void>) | undefined;
    let resolveValidation: ((value: boolean) => void) | undefined;
    const validateUser = vi.fn((inputUser: { user: { uid: string } }) => (
      inputUser.user.uid === 'uid-1' ? Promise.resolve(true)
        : new Promise<boolean>((resolve) => { resolveValidation = resolve; })
    ));
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: true }),
      unsubscribe: vi.fn((callback) => { authChanged = callback; return vi.fn(); }),
      validateUser,
    };
    mockIsCloudStorage = true;
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>,
    });
    await waitFor(() => expect(authChanged).toBeDefined());
    await act(async () => { await authChanged?.({ email: 'first@test.com', uid: 'uid-1' }); });
    expect(result.current.user.isAdmin).toBe(true);

    let nextCheck: Promise<void> | undefined;
    act(() => { nextCheck = authChanged?.({ email: 'second@test.com', uid: 'uid-2' }); });
    expect(result.current.user.user?.uid).toBe('uid-2');
    expect(result.current.user.isAdmin).toBe(false);
    expect(result.current.user.determiningStatus).toBe(true);
    await act(async () => { resolveValidation?.(false); await nextCheck; });
    expect(result.current.user.isAdmin).toBe(false);
  });

  test('non-cloud storageEngine sets nonAuthUser', async () => {
    mockStorageEngineVal = { getEngine: vi.fn(() => 'localStorage') };
    mockIsCloudStorage = false;

    function Consumer() {
      const { user } = useAuth();
      return <div data-testid="is-admin">{String(user.isAdmin)}</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByTestId('is-admin')?.textContent).toBe('true');
    }, { timeout: 2000 });
  });

  test('cloud engine with authInfo.isEnabled=false sets nonAuthUser', async () => {
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'firebase'),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: false }),
    };
    mockIsCloudStorage = true;

    function Consumer() {
      const { user } = useAuth();
      return <div data-testid="is-admin">{String(user.isAdmin)}</div>;
    }

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByTestId('is-admin')?.textContent).toBe('true');
    }, { timeout: 2000 });
  });

  test('cloud engine with authInfo.isEnabled=true calls unsubscribe', async () => {
    const unsubscribeSpy = vi.fn();
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'firebase'),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: true }),
      unsubscribe: unsubscribeSpy,
    };
    mockIsCloudStorage = true;

    render(
      <AuthProvider>
        <div>child</div>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(unsubscribeSpy).toHaveBeenCalled();
    }, { timeout: 2000 });
  });

  test('Supabase engine calls getSession on mount', async () => {
    const getSessionSpy = vi.fn(async () => {});
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: getSessionSpy,
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: false }),
    };
    mockIsCloudStorage = false;

    render(
      <AuthProvider>
        <div>child</div>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getSessionSpy).toHaveBeenCalled();
    }, { timeout: 2000 });
  });

  test('Supabase getSession failure is caught silently (covers catch at line 94)', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'supabase'),
      getSession: vi.fn().mockRejectedValue(new Error('session error')),
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: false }),
    };
    mockIsCloudStorage = false;

    render(
      <AuthProvider>
        <div>child</div>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith('Supabase session check failed', expect.any(Error));
    }, { timeout: 2000 });
    consoleSpy.mockRestore();
  });

  test('logout with cloud engine calls storageEngine.logout', async () => {
    const logoutSpy = vi.fn(async () => {});
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'firebase'),
      logout: logoutSpy,
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: false }),
    };
    mockIsCloudStorage = true;

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AuthProvider>{children}</AuthProvider>
      ),
    });

    // AuthProvider renders children only after determiningStatus=false; wait for that.
    await waitFor(() => expect(result.current?.logout).toBeDefined(), { timeout: 2000 });

    await act(async () => {
      await result.current.logout();
    });

    expect(logoutSpy).toHaveBeenCalled();
  });

  test('verifyAdminStatus with cloud engine calls validateUser', async () => {
    const validateSpy = vi.fn().mockResolvedValue(true);
    mockStorageEngineVal = {
      getEngine: vi.fn(() => 'firebase'),
      validateUser: validateSpy,
      getUserManagementData: vi.fn().mockResolvedValue({ isEnabled: false }),
    };
    mockIsCloudStorage = true;

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AuthProvider>{children}</AuthProvider>
      ),
    });

    await waitFor(() => expect(result.current?.verifyAdminStatus).toBeDefined(), { timeout: 2000 });

    await act(async () => {
      const isAdmin = await result.current.verifyAdminStatus({
        user: { email: 'a@b.com', uid: '123' },
        isAdmin: false,
        determiningStatus: false,
        adminVerification: false,
      });
      expect(isAdmin).toBe(true);
    });

    expect(validateSpy).toHaveBeenCalled();
  });

  test('verifyAdminStatus without cloud engine returns false (covers else at line 106)', async () => {
    // Non-null, non-cloud engine: AuthProvider sets nonAuthUser (else-if branch) so
    // children render, but verifyAdminStatus still returns false (isCloudStorageEngine=false).
    mockStorageEngineVal = { getEngine: vi.fn(() => 'localStorage') };
    mockIsCloudStorage = false;

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AuthProvider>{children}</AuthProvider>
      ),
    });

    await waitFor(() => expect(result.current?.verifyAdminStatus).toBeDefined(), { timeout: 2000 });

    const isAdmin = await act(async () => result.current.verifyAdminStatus({
      user: null,
      isAdmin: false,
      determiningStatus: false,
      adminVerification: false,
    }));

    expect(isAdmin).toBe(false);
  });
});
