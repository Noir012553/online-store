import { Activity, ArrowLeftRight, ChevronDown, CircleAlert, GitBranch, GitCommit, LoaderCircle, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { toast } from 'sonner';
import { withAdminLayout } from '../../components/admin/withAdminLayout';
import { Button } from '../../components/ui/button';
import { deploymentAPI, settingsAPI, type DeploymentAuditEvent, type DeploymentControlPlaneEvent, type DeploymentJob, type DeploymentRevisionResult, type DeploymentRouterConfig, type DeploymentSourceBranch, type DeploymentSourceCommit, type DeploymentSourceRepository, type DeploymentSourceControlStatus, type DeploymentStagingApproval, type DeploymentStagingStatus, type DeploymentStatus } from '../../lib/api';
import { normalizeSiteUrl } from '../../lib/seo';
import { useTranslation } from '../../lib/i18n';
import { getIntlLocale } from '../../lib/localeUtils';

export const getServerSideProps = async () => ({ props: {} });

const terminalStatuses = new Set(['succeeded', 'failed']);
const suggestionStorageKey = 'deployment-config-suggestions-v1';
type DeploymentSuggestions = {
  TUNNEL_FRONTEND_ORIGIN: string[];
  TUNNEL_BACKEND_ORIGIN: string[];
  VERCEL_FRONTEND_ORIGIN: string[];
  RENDER_BACKEND_ORIGIN: string[];
  routerUrls: string[];
  runnerIds: string[];
  runnerTokenPaths: string[];
};
type SuggestionOption = { value: string; label: string };
const emptySuggestions: DeploymentSuggestions = {
  TUNNEL_FRONTEND_ORIGIN: [],
  TUNNEL_BACKEND_ORIGIN: [],
  VERCEL_FRONTEND_ORIGIN: [],
  RENDER_BACKEND_ORIGIN: [],
  routerUrls: [],
  runnerIds: [],
  runnerTokenPaths: [],
};
const formatTime = (value: number | string | null | undefined, locale: string) => value ? new Date(value).toLocaleString(locale) : '—';
const formatAuditRevision = (revision?: DeploymentAuditEvent['revision']) => revision?.sha
  ? `${revision.fullName || ''}@${revision.branch || ''} · ${revision.sha.slice(0, 12)}`
  : '';
const deploymentText = (t: (key: string, namespace?: string) => string, key: string, values: Record<string, string> = {}) =>
  Object.entries(values).reduce((message, [name, value]) => message.replaceAll(`{${name}}`, value), t(`deployment_${key}`, 'admin-deployment'));

// Chuẩn hóa mã enum/status (vd "stopTunnelApps", "staging-verification") thành khóa dịch deployment_enum_*.
const enumTranslationKey = (value: string) =>
  `deployment_enum_${value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase()}`;

const getTunnelDomain = (frontendOrigin: string, backendOrigin: string) => {
  for (const [origin, prefix] of [[frontendOrigin, 'tunnel-frontend'], [backendOrigin, 'tunnel-backend']] as const) {
    try {
      const url = new URL(origin);
      if (url.hostname.startsWith(`${prefix}.`)) return `${url.hostname.slice(prefix.length + 1)}${url.port ? `:${url.port}` : ''}`;
    } catch {
      continue;
    }
  }
  return '';
};

const getTunnelOriginHost = (value: string) => {
  try {
    const domain = value.trim().replace(/^https?:\/\//i, '');
    const url = new URL(`https://${domain}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.')) return '';
    return `${url.hostname}${url.port ? `:${url.port}` : ''}`;
  } catch {
    return '';
  }
};

type SuggestionInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'list'> & {
  value: string;
  suggestions: SuggestionOption[];
  onChange: (value: string) => void;
  onValueBlur?: (value: string) => void;
};

function SuggestionInput({ value, suggestions, onChange, onValueBlur, className, ...inputProps }: SuggestionInputProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [filterMatches, setFilterMatches] = useState(false);
  const filteredSuggestions = suggestions
    .filter((suggestion) => !filterMatches || suggestion.value !== value)
    .filter((suggestion) => !filterMatches || !value || suggestion.value.toLowerCase().includes(value.toLowerCase()))
    .slice(0, 8);

  return (
    <div className="relative mt-1 w-full min-w-0">
      <input
        {...inputProps}
        value={value}
        onFocus={() => { setOpen(true); setFilterMatches(false); }}
        onBlur={(event) => { onValueBlur?.(event.currentTarget.value); setOpen(false); }}
        onChange={(event) => { onChange(event.target.value); setFilterMatches(true); setOpen(true); }}
        className={`${className || ''} pr-10`}
        aria-autocomplete="list"
        aria-expanded={open}
      />
      <button
        type="button"
        aria-label={t('deployment_suggestions_toggle', 'admin-deployment')}
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => { setFilterMatches(false); setOpen((current) => !current); }}
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      >
        <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {filteredSuggestions.length ? filteredSuggestions.map((suggestion) => (
            <button
              key={suggestion.value}
              type="button"
              role="option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { onChange(suggestion.value); onValueBlur?.(suggestion.value); setOpen(false); }}
              className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
            >
              <span className="block truncate">{suggestion.label}</span>
              {suggestion.label !== suggestion.value && <span className="block truncate text-xs text-slate-500">{suggestion.value}</span>}
            </button>
          )) : (
            <p className="px-3 py-2 text-sm text-slate-500">{t('deployment_no_suggestions', 'admin-deployment')}</p>
          )}
        </div>
      )}
    </div>
  );
}

const getDeploymentErrorMessage = (error: unknown, fallback: string, t: (key: string, namespace?: string) => string) => {
  const details = error && typeof error === 'object' ? error as {
    code?: unknown;
    status?: unknown;
  } : {};
  const code = details.code;
  if (code === 'DEPLOYMENT_ROUTER_NOT_CONFIGURED') return t('deployment_error_router_not_configured', 'admin-deployment');
  if (error instanceof Error && error.message === 'Deployment router is not configured safely') return t('deployment_error_worker_config', 'admin-deployment');
  if (code === 'DEPLOYMENT_ROUTER_AUTH_FAILED') return t('deployment_error_control_token', 'admin-deployment');
  if (code === 'DEPLOYMENT_ROUTER_UNAVAILABLE') return t('deployment_error_worker_unavailable', 'admin-deployment');
  if (code === 'DEPLOYMENT_ROUTER_CONFIG_STORE_UNAVAILABLE' || code === 'PROVIDER_CONFIG_STORE_UNAVAILABLE') return t('deployment_error_encryption_store', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_ROUTER_URL') return t('deployment_error_router_url', 'admin-deployment');
  if (code === 'DEPLOYMENT_CONTROL_TOKEN_REQUIRED') return t('deployment_error_control_token_required', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_CONTROL_TOKEN') return t('deployment_error_control_token_invalid', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_ORIGIN') return t('deployment_error_origin', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_RUNNER_ID') return t('deployment_error_runner_id', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_RUNNER_TOKEN') return t('deployment_error_runner_token', 'admin-deployment');
  if (code === 'DEPLOYMENT_RUNNER_TOKEN_NOT_CONFIGURED') return t('deployment_error_runner_token_missing', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_RUNNER_TOKEN_FILE') return t('deployment_error_runner_token_file', 'admin-deployment');
  if (code === 'INVALID_DEPLOYMENT_CHECKLIST') return t('deployment_error_checklist', 'admin-deployment');
  if (code === 'ROUTE_NOT_FOUND') return t('deployment_error_route_missing', 'admin-deployment');
  if (code === 'REAUTHENTICATION_FAILED') return t('deployment_error_reauth', 'admin-deployment');
  if (code === 'SOURCE_CONTROL_OAUTH_NOT_CONFIGURED') return t('deployment_source_control_oauth_not_configured', 'admin-deployment');
  if (code === 'SOURCE_CONTROL_NOT_CONNECTED') return t('deployment_source_control_not_connected_error', 'admin-deployment');
  if (code === 'SOURCE_CONTROL_TOKEN_EXPIRED') return t('deployment_source_control_token_expired', 'admin-deployment');
  if (code === 'STAGING_DEPLOYMENTS_NOT_READY') return t('deployment_source_staging_not_ready', 'admin-deployment');
  if (code === 'SOURCE_CONTROL_ACCESS_DENIED') return t('deployment_source_invalid_token', 'admin-deployment');
  if (code === 'SOURCE_CONTROL_API_UNAVAILABLE' || code === 'SOURCE_CONTROL_API_FAILED' || code === 'VERCEL_API_UNAVAILABLE' || code === 'RENDER_API_UNAVAILABLE') return t('deployment_source_api_error', 'admin-deployment');
  if (code === 'VERCEL_SOURCE_REPOSITORY_MISMATCH') return t('deployment_source_vercel_mismatch', 'admin-deployment');
  if (code === 'RENDER_SOURCE_REPOSITORY_MISMATCH' || code === 'RENDER_STAGING_SERVICE_MISMATCH') return t('deployment_source_render_mismatch', 'admin-deployment');
  if (error instanceof Error && error.message === 'network_error_title') return t('error_network_title', 'common');
  if (error instanceof Error && error.message === 'INVALID_RUNNER_TOKEN_RESPONSE') return t('deployment_error_invalid_runner_response', 'admin-deployment');
  return error instanceof Error && !['http_error', 'api_error'].includes(error.message) ? error.message : fallback;
};

const createRandomToken = () => {
  if (!window.crypto?.getRandomValues) throw new Error('Web Crypto unavailable');
  const bytes = window.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const copyToken = async (token: string, tokenType: 'control' | 'runner', t: (key: string, namespace?: string) => string) => {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(token);
    toast.success(deploymentText(t, 'token_copied', { tokenType: t(`deployment_${tokenType}_token`, 'admin-deployment') }));
  } catch {
    toast.error(t('deployment_token_copy_failed', 'admin-deployment'));
  }
};

function RevealRunnerToken({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation();
  const tr = (key: string, values: Record<string, string> = {}) => deploymentText(t, key, values);
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => { request.current?.abort(); }, []);

  const reveal = async () => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const response = await deploymentAPI.revealRunnerToken(password, controller.signal);
      if (controller.signal.aborted) return;
      const revealedToken = 'runnerToken' in response ? response.runnerToken : 'runnerToken' in response.data ? response.data.runnerToken : response.data.value;
      if (typeof revealedToken !== 'string' || !revealedToken) throw new Error('INVALID_RUNNER_TOKEN_RESPONSE');
      setToken(revealedToken);
      setPassword('');
    } catch (requestError) {
      if (!controller.signal.aborted) setError(getDeploymentErrorMessage(requestError, tr('reveal_runner_error'), t));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const dismiss = () => {
    request.current?.abort();
    setPassword('');
    setToken('');
    setError('');
    onDismiss();
  };

  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h3 className="font-semibold text-slate-900">{tr('reveal_runner_title')}</h3>
      <p className="mt-1 text-xs text-slate-600">{tr('reveal_runner_description')}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!token ? (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void reveal(); }}>
          <label className="block min-w-0 flex-1 text-sm font-medium text-slate-800">{tr('admin_password')}
            <input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
          </label>
          <Button type="submit" disabled={loading || !password}>{loading && <LoaderCircle className="animate-spin" />} {tr('reveal_token')}</Button>
          <Button type="button" variant="outline" onClick={dismiss}>{tr('close')}</Button>
        </form>
      ) : (
        <div className="mt-3">
          <label className="block text-sm font-medium text-slate-800">{tr('stored_runner_token')}
            <input type="text" readOnly value={token} onFocus={(event) => event.currentTarget.select()} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void copyToken(token, 'runner', t)}>{tr('copy_token')}</Button>
            <Button type="button" variant="outline" onClick={dismiss}>{tr('close_clear')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

type SourceProvider = 'github' | 'gitlab';
type SourceRepository = DeploymentSourceRepository & { provider: SourceProvider };
type StagingTarget = 'vercel' | 'render' | 'vercel-render';

function DeploymentAdminPage() {
  const { t, loadNamespace, locale } = useTranslation();
  const tr = (key: string, values: Record<string, string> = {}) => deploymentText(t, key, values);
  // Dịch mã enum/status; nếu thiếu bản dịch thì trả về nguyên mã gốc.
  const trEnum = (value: string) => {
    const key = enumTranslationKey(value);
    const translated = t(key, 'admin-deployment');
    return translated === key ? value : translated;
  };
  const [status, setStatus] = useState<DeploymentStatus | null>(null);
  const [routerConfig, setRouterConfig] = useState<DeploymentRouterConfig | null>(null);
  const [routerUrl, setRouterUrl] = useState('');
  const [controlToken, setControlToken] = useState('');
  const [runnerToken, setRunnerToken] = useState('');
  const [revealOpen, setRevealOpen] = useState(false);
  const [tunnelDomain, setTunnelDomain] = useState('');
  const [storeDomain, setStoreDomain] = useState('');
  const [workerOrigins, setWorkerOrigins] = useState<DeploymentRouterConfig['workerOrigins']>({
    TUNNEL_FRONTEND_ORIGIN: '',
    TUNNEL_BACKEND_ORIGIN: '',
    VERCEL_FRONTEND_ORIGIN: '',
    RENDER_BACKEND_ORIGIN: '',
  });
  const [runnerId, setRunnerId] = useState('laptop-store-windows-01');
  const [runnerTokenFilePath, setRunnerTokenFilePath] = useState('');
  const [readinessChecklist, setReadinessChecklist] = useState<DeploymentRouterConfig['readinessChecklist']>({
    WORKER_DEPLOYED: false,
    RUNNER_CONFIGURED: false,
    STAGING_VERIFIED: false,
  });
  const [suggestions, setSuggestions] = useState(emptySuggestions);
  const [reauthPassword, setReauthPassword] = useState('');
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState('');
  const [job, setJob] = useState<DeploymentJob | null>(null);
  const [audit, setAudit] = useState<DeploymentAuditEvent[]>([]);
  const [controlPlaneEvents, setControlPlaneEvents] = useState<DeploymentControlPlaneEvent[]>([]);
  const [preflight, setPreflight] = useState<Record<string, boolean | null>>({});
  const [sourceStatus, setSourceStatus] = useState<DeploymentSourceControlStatus | null>(null);
  const [sourceConnecting, setSourceConnecting] = useState<'github' | 'gitlab' | null>(null);
  const [sourceError, setSourceError] = useState('');
  const [sourceLoading, setSourceLoading] = useState(false);
  const [repositories, setRepositories] = useState<SourceRepository[]>([]);
  const [repositorySearch, setRepositorySearch] = useState('');
  const [selectedRepository, setSelectedRepository] = useState<SourceRepository | null>(null);
  const [branches, setBranches] = useState<DeploymentSourceBranch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [commits, setCommits] = useState<DeploymentSourceCommit[]>([]);
  const [selectedCommit, setSelectedCommit] = useState<DeploymentSourceCommit | null>(null);
  const [stagingTarget, setStagingTarget] = useState<StagingTarget>('vercel-render');
  const [showDeployConfirmation, setShowDeployConfirmation] = useState(false);
  const [deployPassword, setDeployPassword] = useState('');
  const [stagingVerificationPassword, setStagingVerificationPassword] = useState('');
  const [stagingVerificationConfirmed, setStagingVerificationConfirmed] = useState(false);
  const [stagingVerificationBusy, setStagingVerificationBusy] = useState(false);
  const [stagingProviderStatus, setStagingProviderStatus] = useState<{ revisionKey: string; status: DeploymentStagingStatus } | null>(null);
  const [stagingProviderStatusError, setStagingProviderStatusError] = useState('');
  const [stagingStatusRefreshKey, setStagingStatusRefreshKey] = useState(0);
  const [stagingApproval, setStagingApproval] = useState<{ revisionKey: string; approval: DeploymentStagingApproval } | null>(null);
  const [writerHandoffConfirmed, setWriterHandoffConfirmed] = useState(false);
  const [sourceDeployBusy, setSourceDeployBusy] = useState(false);
  const [sourceDeployResult, setSourceDeployResult] = useState<DeploymentRevisionResult | null>(null);
  const [deployedStagingRevision, setDeployedStagingRevision] = useState<string | null>(null);
  const [preflightStagingRevision, setPreflightStagingRevision] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const selectedStagingRevisionKey = selectedRepository && selectedBranch && selectedCommit
    ? `${selectedRepository.provider}:${selectedRepository.id}:${selectedRepository.fullName}:${selectedBranch}:${selectedCommit.sha}:${stagingTarget}`
    : null;
  const stagingDeployAccepted = stagingTarget === 'vercel-render'
    && Boolean(selectedStagingRevisionKey)
    && deployedStagingRevision === selectedStagingRevisionKey;
  const providerReadinessVerified = stagingDeployAccepted
    && stagingProviderStatus?.revisionKey === selectedStagingRevisionKey
    && stagingProviderStatus.status.ready;
  const stagingSmokeVerified = providerReadinessVerified
    && stagingApproval?.revisionKey === selectedStagingRevisionKey
    && new Date(stagingApproval.approval.expiresAt).getTime() > Date.now();
  const vercelRenderPreflight = stagingSmokeVerified && preflightStagingRevision === selectedStagingRevisionKey
    ? preflight['vercel-render']
    : null;
  const stagingPreflightPassed = vercelRenderPreflight === true;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await deploymentAPI.getConfig();
      setRouterConfig(response.data);
      setRouterUrl(response.data.routerUrl);
      setWorkerOrigins(response.data.workerOrigins);
      setTunnelDomain(getTunnelDomain(response.data.workerOrigins.TUNNEL_FRONTEND_ORIGIN, response.data.workerOrigins.TUNNEL_BACKEND_ORIGIN));
      setRunnerId(response.data.runnerId);
      setRunnerTokenFilePath(response.data.runnerTokenFilePath);
      setReadinessChecklist(response.data.readinessChecklist);
      setConfigError('');
    } catch (requestError) {
      setConfigError(getDeploymentErrorMessage(requestError, tr('config_load_error'), t));
    }
    try {
      const [current, events] = await Promise.all([deploymentAPI.getStatus(), deploymentAPI.getAudit()]);
      setStatus(current);
      setJob(current.activeJob);
      setAudit(events.data || []);
      setControlPlaneEvents(events.controlPlaneEvents || []);
    } catch (requestError) {
      setStatus(null);
      setError(getDeploymentErrorMessage(requestError, tr('status_load_error'), t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void loadNamespace('admin-deployment'); }, [loadNamespace]);

  useEffect(() => {
    setDeployedStagingRevision(null);
    setStagingApproval(null);
    setStagingVerificationConfirmed(false);
    setStagingVerificationPassword('');
    setStagingProviderStatus(null);
    setStagingProviderStatusError('');
    setPreflightStagingRevision(null);
    setPreflight((current) => ({ ...current, 'vercel-render': null }));
    setWriterHandoffConfirmed(false);
  }, [selectedStagingRevisionKey]);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => { setWriterHandoffConfirmed(false); }, [status?.mode]);

  useEffect(() => {
    if (!stagingDeployAccepted || !selectedRepository || !selectedBranch || !selectedCommit || !selectedStagingRevisionKey) {
      setStagingProviderStatus(null);
      setStagingProviderStatusError('');
      return;
    }
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const response = await deploymentAPI.getStagingDeploymentStatus({
          provider: selectedRepository.provider,
          repositoryId: selectedRepository.id,
          fullName: selectedRepository.fullName,
          branch: selectedBranch,
          sha: selectedCommit.sha,
        });
        if (!active) return;
        setStagingProviderStatus({ revisionKey: selectedStagingRevisionKey, status: response.data });
        setStagingProviderStatusError('');
        const terminal = response.data.deployments.some((deployment) => ['failed', 'unverified', 'sha_mismatch', 'error'].includes(deployment.status));
        if (!response.data.ready && !terminal) timer = window.setTimeout(() => { void refresh(); }, 10000);
      } catch {
        if (!active) return;
        setStagingProviderStatusError(tr('source_staging_status_error'));
        timer = window.setTimeout(() => { void refresh(); }, 30000);
      }
    };
    void refresh();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [stagingDeployAccepted, selectedRepository, selectedBranch, selectedCommit, selectedStagingRevisionKey, stagingStatusRefreshKey]);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    const refreshStatus = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const current = await deploymentAPI.getStatus();
        if (active) {
          setStatus(current);
          setJob(current.activeJob);
        }
      } catch {
        if (active) setStatus(null);
      } finally {
        refreshing = false;
      }
    };
    const interval = window.setInterval(() => { void refreshStatus(); }, 30_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshStatus();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    settingsAPI.getPublic().then((settings) => {
      if (active) setStoreDomain(normalizeSiteUrl(settings.branding.siteUrl));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setSourceLoading(true);
    deploymentAPI.getSourceControlConfig().then(async (response) => {
      if (!active) return;
      const sourceStatus = {
        github: response.data?.github || { connected: false, connectedAt: null, expiresAt: null },
        gitlab: response.data?.gitlab || { connected: false, connectedAt: null, expiresAt: null },
      };
      setSourceStatus(sourceStatus);
      const providers = (['github', 'gitlab'] as const).filter((provider) => sourceStatus[provider]?.connected === true);
      const lists = await Promise.all(providers.map(async (provider) => {
        try {
          return { provider, repositories: (await deploymentAPI.getSourceRepositories(provider)).data };
        } catch {
          if (active) setSourceError(tr('source_control_error'));
          return { provider, repositories: [] };
        }
      }));
      if (active) setRepositories(lists.flatMap(({ provider, repositories: entries }) => entries.map((repository) => ({ ...repository, provider }))));
    }).catch(() => {
      if (active) {
        setSourceStatus(null);
        setRepositories([]);
        setSourceError(tr('source_control_load_error'));
      }
    }).finally(() => {
      if (active) setSourceLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedRepository) {
      setBranches([]);
      setSelectedBranch('');
      setCommits([]);
      setSelectedCommit(null);
      return;
    }
    let active = true;
    setSourceLoading(true);
    setBranches([]);
    setCommits([]);
    setSelectedBranch('');
    setSelectedCommit(null);
    deploymentAPI.getSourceBranches(selectedRepository.provider, selectedRepository.id).then((response) => {
      if (!active) return;
      setBranches(response.data);
      const defaultBranch = response.data.find((branch) => branch.name === selectedRepository.defaultBranch);
      setSelectedBranch(defaultBranch?.name || response.data[0]?.name || '');
    }).catch(() => {
      if (active) setSourceError(tr('source_control_error'));
    }).finally(() => {
      if (active) setSourceLoading(false);
    });
    return () => { active = false; };
  }, [selectedRepository]);

  useEffect(() => {
    if (!selectedRepository || !selectedBranch) {
      setCommits([]);
      setSelectedCommit(null);
      return;
    }
    let active = true;
    setSourceLoading(true);
    // Xóa danh sách commit cũ ngay khi đổi branch để tránh chọn nhầm commit không thuộc branch.
    setCommits([]);
    setSelectedCommit(null);
    deploymentAPI.getSourceCommits(selectedRepository.provider, selectedRepository.id, selectedBranch).then((response) => {
      if (!active) return;
      setCommits(response.data);
      // Tự chọn commit mới nhất của branch để nút Deploy dùng được ngay, tránh chọn nhầm commit của branch khác.
      setSelectedCommit(response.data[0] ?? null);
    }).catch(() => {
      if (active) setSourceError(tr('source_control_error'));
    }).finally(() => {
      if (active) setSourceLoading(false);
    });
    return () => { active = false; };
  }, [selectedRepository, selectedBranch]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(suggestionStorageKey);
      if (!stored) return;
      const parsed = JSON.parse(stored);
      setSuggestions(Object.fromEntries(Object.keys(emptySuggestions).map((key) => [
        key,
        Array.isArray(parsed?.[key]) ? parsed[key].filter((value: unknown) => typeof value === 'string').slice(0, 8) : [],
      ])) as typeof emptySuggestions);
    } catch {
      setSuggestions(emptySuggestions);
    }
  }, []);

  const rememberSuggestion = (key: keyof typeof emptySuggestions, value: string) => {
    const normalized = value.trim();
    if (!normalized) return;
    const next = [normalized, ...suggestions[key].filter((item) => item !== normalized)].slice(0, 8);
    const updated = { ...suggestions, [key]: next };
    setSuggestions(updated);
    try {
      localStorage.setItem(suggestionStorageKey, JSON.stringify(updated));
    } catch {
      return;
    }
  };

  useEffect(() => {
    if (!job || terminalStatuses.has(job.status)) return;
    const timer = window.setInterval(async () => {
      try {
        const updated = await deploymentAPI.getJob(job.id);
        setJob(updated);
        if (terminalStatuses.has(updated.status)) {
          const [current, events] = await Promise.all([deploymentAPI.getStatus(), deploymentAPI.getAudit()]);
          setStatus(current);
          setAudit(events.data || []);
          setControlPlaneEvents(events.controlPlaneEvents || []);
          toast[updated.status === 'succeeded' ? 'success' : 'error'](
            updated.status === 'succeeded' ? tr('job_complete') : tr('job_failed'),
          );
        }
      } catch {
        setError(tr('control_plane_disconnected'));
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [job]);

  const saveRouterConfig = async () => {
    setConfigSaving(true);
    setConfigError('');
    try {
      await deploymentAPI.saveConfig({
        routerUrl,
        controlToken,
        workerOrigins,
        runnerId,
        runnerToken,
        runnerTokenFilePath,
        readinessChecklist,
        password: reauthPassword,
      });
      setControlToken('');
      setRunnerToken('');
      setRevealOpen(false);
      setReauthPassword('');
      toast.success(tr('config_saved'));
      await loadData();
    } catch (requestError) {
      setConfigError(getDeploymentErrorMessage(requestError, tr('save_config_error'), t));
    } finally {
      setConfigSaving(false);
    }
  };

  const generateRunnerToken = () => {
    try {
      setRunnerToken(createRandomToken());
    } catch {
      toast.error(tr('error_invalid_token'));
    }
  };

  const generateControlToken = () => {
    try {
      setControlToken(createRandomToken());
    } catch {
      toast.error(tr('error_invalid_token'));
    }
  };

  const runPreflight = async (mode: DeploymentStatus['mode']) => {
    if (mode === 'vercel-render' && !stagingSmokeVerified) return;
    setBusy(`preflight:${mode}`);
    try {
      const result = await deploymentAPI.preflight(mode);
      setPreflight((current) => ({ ...current, [mode]: result.passed }));
      if (mode === 'vercel-render') setPreflightStagingRevision(selectedStagingRevisionKey);
      const modeLabel = tr(mode === 'tunnel' ? 'tunnel_mode' : 'vercel_render_mode');
      const renderHint = mode === 'vercel-render' ? ` ${tr('render_sleep_hint')}` : '';
      toast[result.passed ? 'success' : 'error'](result.passed
        ? tr('preflight_passed', { mode: modeLabel })
        : `${tr('preflight_failed', { mode: modeLabel })}${renderHint}`);
    } catch (requestError) {
      setPreflight((current) => ({ ...current, [mode]: false }));
      if (mode === 'vercel-render') setPreflightStagingRevision(selectedStagingRevisionKey);
      const details = requestError && typeof requestError === 'object' ? requestError as { status?: unknown; code?: unknown } : {};
      const codes = [typeof details.status === 'number' ? `HTTP ${details.status}` : '', typeof details.code === 'string' ? details.code : ''].filter(Boolean).join(' · ');
      const renderHint = mode === 'vercel-render' && [502, 503, 504].includes(Number(details.status))
        ? ` ${tr('render_sleep_hint')}`
        : '';
      toast.error(`${codes ? `${codes} · ` : ''}${getDeploymentErrorMessage(requestError, tr('preflight_error'), t)}${renderHint}`);
    } finally {
      setBusy(null);
    }
  };

  const runCutover = async () => {
    if (!selectedRepository || !selectedBranch || !selectedCommit || !stagingApproval || !writerHandoffConfirmed) return;
    setBusy('cutover');
    try {
      const created = await deploymentAPI.cutover({
        provider: selectedRepository.provider,
        repositoryId: selectedRepository.id,
        fullName: selectedRepository.fullName,
        branch: selectedBranch,
        sha: selectedCommit.sha,
        approvalId: stagingApproval.approval.id,
        confirmed: true,
        writerHandoffConfirmed: true,
      });
      setStagingApproval(null);
      setWriterHandoffConfirmed(false);
      setJob(created);
      toast.info(tr('job_created', { id: created.id }));
    } catch (requestError) {
      setStagingApproval(null);
      setStagingVerificationConfirmed(false);
      toast.error(getDeploymentErrorMessage(requestError, tr('cutover_error'), t));
      await loadData();
    } finally {
      setBusy(null);
    }
  };

  const startCutover = () => {
    if (!stagingPreflightPassed || !writerHandoffConfirmed) return;
    toast.warning(tr('cutover_confirm'), {
      duration: Infinity,
      action: { label: tr('confirm_action'), onClick: () => { void runCutover(); } },
      cancel: { label: tr('cancel_action'), onClick: () => undefined },
    });
  };

  const verifyStagingRevision = async () => {
    if (!selectedRepository || !selectedBranch || !selectedCommit || !stagingVerificationConfirmed || !providerReadinessVerified) return;
    setStagingVerificationBusy(true);
    setSourceError('');
    try {
      const response = await deploymentAPI.verifyStagingRevision({
        provider: selectedRepository.provider,
        repositoryId: selectedRepository.id,
        fullName: selectedRepository.fullName,
        branch: selectedBranch,
        sha: selectedCommit.sha,
        confirmed: true,
        password: stagingVerificationPassword,
      });
      setStagingApproval({ revisionKey: selectedStagingRevisionKey!, approval: response.data });
      setStagingVerificationPassword('');
      setPreflightStagingRevision(null);
      setPreflight((current) => ({ ...current, 'vercel-render': null }));
      toast.success(tr('source_staging_verification_saved'));
    } catch (requestError) {
      toast.error(getDeploymentErrorMessage(requestError, tr('source_staging_verification_failed'), t));
    } finally {
      setStagingVerificationBusy(false);
    }
  };

  const runRollback = async () => {
    if (!writerHandoffConfirmed) return;
    setBusy('rollback');
    try {
      const created = await deploymentAPI.rollback();
      setWriterHandoffConfirmed(false);
      setJob(created);
      toast.info(tr('rollback_job_created', { id: created.id }));
    } catch (requestError) {
      toast.error(getDeploymentErrorMessage(requestError, tr('rollback_error'), t));
      await loadData();
    } finally {
      setBusy(null);
    }
  };

  const startRollback = () => {
    if (!writerHandoffConfirmed) return;
    toast.warning(tr('rollback_confirm'), {
      duration: Infinity,
      action: { label: tr('confirm_action'), onClick: () => { void runRollback(); } },
      cancel: { label: tr('cancel_action'), onClick: () => undefined },
    });
  };

  const connectSourceControl = async (provider: 'github' | 'gitlab') => {
    setSourceConnecting(provider);
    setSourceError('');
    try {
      const response = await deploymentAPI.startSourceControlOAuth(provider);
      window.location.assign(response.data.authorizationUrl);
    } catch (requestError) {
      setSourceError(getDeploymentErrorMessage(requestError, tr('source_control_oauth_start_error'), t));
      setSourceConnecting(null);
    }
  };

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('sourceControl');
    if (!result) return;
    if (result === 'connected') toast.success(tr('source_control_connected'));
    else if (result === 'cancelled') toast.warning(tr('source_control_cancelled'));
    else toast.error(tr('source_control_oauth_failed'));
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
  }, [t]);

  // Poll job deploy-preview chạy nền cho tới khi có kết quả cuối.
  const pollDeployRevisionJob = async (jobId: string): Promise<DeploymentRevisionResult> => {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 2500));
      const { data: snapshot } = await deploymentAPI.getDeploySourceRevisionJob(jobId);
      if (snapshot.status === 'processing') continue;
      if (snapshot.status === 'failed') {
        const failure = new Error(snapshot.error?.code || 'SOURCE_CONTROL_REQUEST_FAILED') as Error & { code?: string };
        failure.code = snapshot.error?.code;
        throw failure;
      }
      if (!snapshot.result) throw new Error('SOURCE_CONTROL_REQUEST_FAILED');
      return snapshot.result;
    }
    throw new Error('request_timeout');
  };

  const deploySelectedRevision = async () => {
    if (!selectedRepository || !selectedBranch || !selectedCommit || !selectedStagingRevisionKey) return;
    // Revision + đích đã deploy và provider đã sẵn sàng: bỏ qua để không xoá xác minh/preflight hiện có.
    if (providerReadinessVerified) return;
    const revisionKey = selectedStagingRevisionKey;
    setSourceDeployBusy(true);
    setSourceError('');
    setDeployedStagingRevision(null);
    setStagingApproval(null);
    setStagingVerificationConfirmed(false);
    setStagingVerificationPassword('');
    setStagingProviderStatus(null);
    setStagingProviderStatusError('');
    setPreflightStagingRevision(null);
    setPreflight((current) => ({ ...current, 'vercel-render': null }));
    try {
      const started = await deploymentAPI.deploySourceRevision({
        provider: selectedRepository.provider,
        repositoryId: selectedRepository.id,
        fullName: selectedRepository.fullName,
        branch: selectedBranch,
        sha: selectedCommit.sha,
        target: stagingTarget,
        password: deployPassword,
      });
      const result = await pollDeployRevisionJob(started.data.jobId);
      setSourceDeployResult(result);
      if (result.success && stagingTarget === 'vercel-render') setDeployedStagingRevision(revisionKey);
      setShowDeployConfirmation(false);
      setDeployPassword('');
      toast[result.success ? 'success' : 'warning'](tr(result.success ? 'source_deploy_success' : 'source_deploy_partial'));
    } catch (requestError) {
      setSourceError(getDeploymentErrorMessage(requestError, tr('source_deploy_failed'), t));
    } finally {
      setSourceDeployBusy(false);
    }
  };

  const buildSuggestions = (values: string[], options: SuggestionOption[] = []) => {
    const byValue = new Map(options.map((option) => [option.value, option]));
    values.filter(Boolean).forEach((value) => {
      if (!byValue.has(value)) byValue.set(value, { value, label: value });
    });
    return [...byValue.values()].slice(0, 8);
  };
  const storeDomainHost = storeDomain ? new URL(storeDomain).hostname.replace(/^www\./i, '') : '';
  const intlLocale = getIntlLocale(locale);
  const originSuggestions = {
    TUNNEL_FRONTEND_ORIGIN: buildSuggestions([workerOrigins.TUNNEL_FRONTEND_ORIGIN, ...suggestions.TUNNEL_FRONTEND_ORIGIN], storeDomainHost ? [{
      value: `https://tunnel-frontend.${storeDomainHost}`,
      label: tr('origin_suggestion'),
    }] : []),
    TUNNEL_BACKEND_ORIGIN: buildSuggestions([workerOrigins.TUNNEL_BACKEND_ORIGIN, ...suggestions.TUNNEL_BACKEND_ORIGIN], storeDomainHost ? [{
      value: `https://tunnel-backend.${storeDomainHost}`,
      label: tr('origin_suggestion'),
    }] : []),
    VERCEL_FRONTEND_ORIGIN: buildSuggestions([workerOrigins.VERCEL_FRONTEND_ORIGIN, ...suggestions.VERCEL_FRONTEND_ORIGIN]),
    RENDER_BACKEND_ORIGIN: buildSuggestions([workerOrigins.RENDER_BACKEND_ORIGIN, ...suggestions.RENDER_BACKEND_ORIGIN]),
  };
  const routerUrlSuggestions = buildSuggestions([routerUrl, ...suggestions.routerUrls]);
  const runnerIdSuggestions = buildSuggestions([runnerId, ...suggestions.runnerIds]);
  const runnerPathSuggestions = buildSuggestions([runnerTokenFilePath, ...suggestions.runnerTokenPaths]);
  const activeJob = job && !terminalStatuses.has(job.status);
  const cutoverReady = status?.switchEnabled === true && status.mode === 'tunnel' && status.runnerOnline && stagingSmokeVerified && stagingPreflightPassed && writerHandoffConfirmed && !activeJob;
  const rollbackReady = status?.switchEnabled === true && status.mode === 'vercel-render' && status.runnerOnline && writerHandoffConfirmed && !activeJob;
  const filteredRepositories = repositories.filter((repository) => repository.fullName.toLowerCase().includes(repositorySearch.trim().toLowerCase()));
  const sourceTargetLabel = stagingTarget === 'vercel-render'
    ? tr('source_target_both')
    : stagingTarget === 'vercel' ? tr('source_target_vercel') : tr('source_target_render');

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-red-600">{tr('super_admin')}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">{tr('title')}</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">{tr('description')}</p>
        </div>
        <Button variant="outline" className="w-full sm:w-auto" onClick={() => void loadData()} disabled={loading || Boolean(busy)}>
          {loading ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} {tr('reload')}
        </Button>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><CircleAlert className="mr-2 inline size-4" />{error}</div>}

      <section aria-labelledby="deployment-setup-title" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 id="deployment-setup-title" className="text-lg font-semibold text-slate-900">{tr('config_title')}</h2>
        <p className="mt-1 text-sm text-slate-600">{tr('config_description')}</p>
        <p className="mt-2 text-sm text-slate-600">{storeDomainHost ? <>{tr('store_domain_hint', { domain: storeDomainHost })}</> : tr('store_domain_missing')}</p>
        {configError && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{configError}</p>}
        {routerConfig && <p className="mt-3 break-words text-xs text-slate-500">{tr('backend_url_status', { status: routerConfig.routerUrlSource === 'unset' ? tr('router_not_configured') : tr('router_saved_source', { source: tr(routerConfig.routerUrlSource) }) })} · Control token: {routerConfig.controlTokenValid ? tr('control_token_valid', { source: tr(routerConfig.controlTokenSource) }) : tr('control_token_invalid_status')} · Runner token: {routerConfig.runnerTokenConfigured ? tr('runner_token_saved') : tr('runner_token_not_saved')} · {tr('encryption_store')}: {routerConfig.storeAvailable ? tr('encryption_store_ready') : tr('encryption_store_not_ready')}</p>}
        {routerConfig && !routerConfig.storeAvailable && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{tr('encryption_key_warning')}</p>}
        <form className="mt-4" onSubmit={(event) => { event.preventDefault(); void saveRouterConfig(); }}>
          <ol className="grid min-w-0 gap-4 md:grid-cols-2">
            <li className="min-w-0 rounded-lg border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">{tr('worker_step')}</h3>
              <p className="mt-1 text-sm text-slate-600">{tr('worker_step_help')}</p>
              <div className="mt-3 grid min-w-0 gap-3">
                <label className="block text-sm font-medium text-slate-800">{tr('tunnel_domain')}
                  <SuggestionInput type="text" value={tunnelDomain} suggestions={storeDomainHost ? [{ value: storeDomainHost, label: tr('tunnel_domain_suggestion') }] : []} onChange={(value) => {
                    const host = getTunnelOriginHost(value);
                    setTunnelDomain(value);
                    if (!host) return;
                    setTunnelDomain(host);
                    setWorkerOrigins((current) => ({
                      ...current,
                      TUNNEL_FRONTEND_ORIGIN: `https://tunnel-frontend.${host}`,
                      TUNNEL_BACKEND_ORIGIN: `https://tunnel-backend.${host}`,
                    }));
                  }} placeholder={storeDomainHost || tr('tunnel_domain_placeholder')} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">{tr('tunnel_domain_hint')}</span>
                </label>
                {([
                  ['TUNNEL_FRONTEND_ORIGIN', tr('tunnel_frontend_origin')],
                  ['TUNNEL_BACKEND_ORIGIN', tr('tunnel_backend_origin')],
                  ['VERCEL_FRONTEND_ORIGIN', tr('vercel_frontend_origin')],
                  ['RENDER_BACKEND_ORIGIN', tr('render_backend_origin')],
                ] as const).map(([key, label]) => (
                  <label key={key} className="block text-sm font-medium text-slate-800">{label}
                    <SuggestionInput type="url" value={workerOrigins[key]} suggestions={originSuggestions[key]} onChange={(value) => setWorkerOrigins((current) => ({ ...current, [key]: value }))} onValueBlur={(value) => rememberSuggestion(key, value)} placeholder={tr('origin_placeholder')} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                    <span className="mt-1 block text-xs font-normal text-slate-500">{tr('origin_hint')}</span>
                  </label>
                ))}
                <label className="block text-sm font-medium text-slate-800">DEPLOYMENT_RUNNER_ID
                  <SuggestionInput required maxLength={128} value={runnerId} suggestions={runnerIdSuggestions} onChange={setRunnerId} onValueBlur={(value) => rememberSuggestion('runnerIds', value)} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                </label>
                <div>
                  <label className="block text-sm font-medium text-slate-800">{tr('runner_token_new')}
                    <input type="text" autoComplete="off" spellCheck={false} maxLength={2048} value={runnerToken} onChange={(event) => setRunnerToken(event.target.value)} placeholder={routerConfig?.runnerTokenConfigured ? tr('keep_existing_token') : tr('token_minimum')} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={generateRunnerToken}>{tr('generate_runner_token')}</Button>
                    <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={!runnerToken} onClick={() => void copyToken(runnerToken, 'runner', t)}>{tr('copy_new_token')}</Button>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{tr('runner_token_help')}</p>
                  <p className="mt-1 text-xs text-slate-600">{tr('token_rotation_help')}</p>
                </div>
              </div>
            </li>
            <li className="min-w-0 rounded-lg border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">{tr('backend_step')}</h3>
              <p className="mt-1 text-sm text-slate-600">{tr('backend_config_help')}</p>
              <div className="mt-3 grid min-w-0 gap-3">
                <label className="block text-sm font-medium text-slate-800">{tr('router_url')}
                  <SuggestionInput type="url" required maxLength={2048} value={routerUrl} suggestions={routerUrlSuggestions} onChange={setRouterUrl} onValueBlur={(value) => rememberSuggestion('routerUrls', value)} placeholder={tr('router_url_placeholder')} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">{tr('router_url_hint')}</span>
                </label>
                <div>
                  <label className="block text-sm font-medium text-slate-800">{tr('control_token_new')}
                    <input type="password" required={!routerConfig?.controlTokenValid} autoComplete="new-password" maxLength={2048} value={controlToken} onChange={(event) => setControlToken(event.target.value)} placeholder={routerConfig?.controlTokenValid ? tr('keep_existing_token') : tr('control_token_minimum')} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={generateControlToken}>{tr('generate_control_token')}</Button>
                    <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={!controlToken} onClick={() => void copyToken(controlToken, 'control', t)}>{tr('copy_new_token')}</Button>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{tr('control_token_help')}</p>
                </div>
                <p className="text-xs text-slate-600">{tr('switch_disabled_note')}</p>
              </div>
            </li>
            <li className="min-w-0 rounded-lg border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">{tr('runner_step')}</h3>
              <p className="mt-1 text-sm text-slate-600">{tr('runner_config_help')}</p>
              <div className="mt-3 grid min-w-0 gap-3">
                <label className="block text-sm font-medium text-slate-800">{tr('router_url')}
                  <SuggestionInput type="url" required value={routerUrl} suggestions={routerUrlSuggestions} onChange={setRouterUrl} onValueBlur={(value) => rememberSuggestion('routerUrls', value)} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-normal text-slate-600" />
                </label>
                <label className="block text-sm font-medium text-slate-800">DEPLOYMENT_RUNNER_ID
                  <input readOnly value={runnerId} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-normal text-slate-600" />
                </label>
                <label className="block text-sm font-medium text-slate-800">DEPLOYMENT_RUNNER_TOKEN_DPAPI_FILE
                  <SuggestionInput maxLength={1024} value={runnerTokenFilePath} suggestions={runnerPathSuggestions} onChange={setRunnerTokenFilePath} onValueBlur={(value) => rememberSuggestion('runnerTokenPaths', value)} placeholder={tr('runner_token_file_placeholder')} className="block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                </label>
              </div>
            </li>
            <li className="min-w-0 rounded-lg border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">{tr('readiness_title')}</h3>
              <p className="mt-1 text-sm text-slate-600">{tr('readiness_help')}</p>
              <div className="mt-3 space-y-3">
                {([
                  ['WORKER_DEPLOYED', tr('check_worker')],
                  ['RUNNER_CONFIGURED', tr('check_runner')],
                  ['STAGING_VERIFIED', tr('check_staging')],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={readinessChecklist[key]} onChange={(event) => setReadinessChecklist((current) => ({ ...current, [key]: event.target.checked }))} className="mt-1" />
                    <span>{label}</span>
                  </label>
                ))}
                <p className="text-xs text-slate-600">{tr('tunnel_origin_warning')}</p>
              </div>
            </li>
          </ol>
          <div className="mt-4 grid min-w-0 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
            <label className="block text-sm font-medium text-slate-800">{tr('admin_password_save')}
              <input type="password" required autoComplete="current-password" value={reauthPassword} onChange={(event) => setReauthPassword(event.target.value)} className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
            </label>
            <div className="flex items-end">
              <Button type="submit" disabled={configSaving || loading || !routerConfig?.storeAvailable || !routerUrl.trim() || !reauthPassword}>
                {configSaving && <LoaderCircle className="animate-spin" />} {tr('save_config')}
              </Button>
            </div>
          </div>
        </form>
        {routerConfig?.runnerTokenConfigured && (revealOpen ? (
          <RevealRunnerToken onDismiss={() => setRevealOpen(false)} />
        ) : (
          <Button type="button" variant="outline" className="mt-4 w-full sm:w-auto" onClick={() => setRevealOpen(true)}>{tr('reveal_runner_title')}</Button>
        ))}
      </section>

      <section aria-labelledby="deployment-source-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 id="deployment-source-title" className="text-lg font-semibold text-slate-900">{tr('source_workflow_title')}</h2>
          <p className="mt-1 text-sm text-slate-600">{tr('source_workflow_description')}</p>
        </div>
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="font-medium text-slate-900">{tr('source_control_connections')}</h3>
          <p className="mt-1 text-xs text-slate-600">{tr('source_control_oauth_help')}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {(['github', 'gitlab'] as const).map((provider) => <div key={provider} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
              <span className="font-medium capitalize">{provider}</span>
              <span className="text-xs text-slate-500">{sourceStatus?.[provider]?.connected ? tr('source_control_configured') : tr('source_control_not_configured')}</span>
              <Button type="button" size="sm" variant="outline" disabled={Boolean(sourceConnecting) || sourceLoading} onClick={() => void connectSourceControl(provider)}>
                {sourceConnecting === provider && <LoaderCircle className="animate-spin" />} {tr(sourceStatus?.[provider]?.connected ? 'source_control_reconnect' : 'source_control_connect')}
              </Button>
            </div>)}
          </div>
        </div>

        {sourceError && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{sourceError}</p>}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label className="min-w-0 flex-1 text-sm font-medium text-slate-800">{tr('source_control_search')}
            <input type="search" value={repositorySearch} onChange={(event) => setRepositorySearch(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
          </label>
          <p className="text-sm text-slate-600">{tr('source_control_status')}: GitHub {sourceStatus?.github?.connected ? tr('source_control_configured') : tr('source_control_not_configured')} · GitLab {sourceStatus?.gitlab?.connected ? tr('source_control_configured') : tr('source_control_not_configured')}</p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-600"><tr><th className="px-4 py-3">{tr('source_provider')}</th><th className="px-4 py-3">{tr('source_repository')}</th><th className="px-4 py-3">{tr('source_visibility')}</th><th className="px-4 py-3">{tr('source_updated')}</th><th className="px-4 py-3" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRepositories.map((repository) => <tr key={`${repository.provider}:${repository.id}`} className={selectedRepository?.id === repository.id && selectedRepository.provider === repository.provider ? 'bg-red-50' : ''}>
                <td className="px-4 py-3 capitalize">{repository.provider}</td>
                <td className="max-w-72 truncate px-4 py-3 font-medium text-slate-900"><a href={repository.url} target="_blank" rel="noreferrer" className="hover:underline">{repository.fullName}</a></td>
                <td className="px-4 py-3">{repository.private ? tr('source_private') : tr('source_public')}</td>
                <td className="whitespace-nowrap px-4 py-3">{formatTime(repository.updatedAt, intlLocale)}</td>
                <td className="px-4 py-3"><Button type="button" size="sm" variant={selectedRepository?.id === repository.id && selectedRepository.provider === repository.provider ? 'default' : 'outline'} onClick={() => { setSelectedRepository(repository); setSourceDeployResult(null); }}>{tr('source_action')}</Button></td>
              </tr>)}
              {!sourceLoading && filteredRepositories.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{tr('source_control_empty')}</td></tr>}
              {sourceLoading && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500"><LoaderCircle className="mr-2 inline size-4 animate-spin" />{tr('waiting')}</td></tr>}
            </tbody>
          </table>
        </div>

        {selectedRepository && <div className="grid gap-4 rounded-lg border border-slate-200 p-4 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="flex items-center gap-2 font-medium text-slate-900"><GitBranch className="size-4" />{tr('source_branch')}</p>
            <label className="sr-only" htmlFor="deployment-source-branch">{tr('source_branch')}</label>
            <select id="deployment-source-branch" value={selectedBranch} onChange={(event) => { setSelectedBranch(event.target.value); setSelectedCommit(null); setSourceDeployResult(null); }} className="block w-full rounded-lg border border-slate-300 px-3 py-2">
              <option value="">{tr('source_choose')}</option>
              {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name} · {branch.sha.slice(0, 8)}</option>)}
            </select>
          </div>
          <div className="space-y-3">
            <p className="flex items-center gap-2 font-medium text-slate-900"><GitCommit className="size-4" />{tr('source_commit')}</p>
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
              {commits.map((commit) => <button key={commit.sha} type="button" onClick={() => { setSelectedCommit(commit); setSourceDeployResult(null); }} className={`block w-full border-b border-slate-100 p-3 text-left last:border-0 hover:bg-slate-50 ${selectedCommit?.sha === commit.sha ? 'bg-red-50' : ''}`}>
                <span className="block break-all font-mono text-xs text-slate-700">{commit.sha}</span>
                <span className="mt-1 block truncate text-sm font-medium text-slate-900">{commit.message || '—'}</span>
                <span className="mt-1 block text-xs text-slate-500">{commit.author} · {formatTime(commit.date, intlLocale)}</span>
              </button>)}
              {!sourceLoading && commits.length === 0 && <p className="p-4 text-sm text-slate-500">{tr('source_no_commits')}</p>}
              {sourceLoading && <p className="p-4 text-sm text-slate-500"><LoaderCircle className="mr-2 inline size-4 animate-spin" />{tr('waiting')}</p>}
            </div>
          </div>
        </div>}

        <div className="grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
          <label className="text-sm font-medium text-slate-800">{tr('source_target')}
            <select value={stagingTarget} onChange={(event) => { setStagingTarget(event.target.value as StagingTarget); setSourceDeployResult(null); }} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2">
              <option value="vercel-render">{tr('source_target_both')}</option>
              <option value="vercel">{tr('source_target_vercel')}</option>
              <option value="render">{tr('source_target_render')}</option>
            </select>
            <span className="mt-1 block text-xs font-normal text-slate-500">{tr('source_target_workflow_help')}</span>
          </label>
          <div className="flex flex-col gap-2">
            <Button type="button" disabled={!selectedRepository || !selectedBranch || !selectedCommit || sourceDeployBusy || sourceLoading || providerReadinessVerified} onClick={() => setShowDeployConfirmation(true)}>
              {sourceDeployBusy && <LoaderCircle className="animate-spin" />} {tr('source_deploy')}
            </Button>
            {providerReadinessVerified && <p role="status" className="text-xs text-amber-800">{tr('source_deploy_duplicate')}</p>}
          </div>
        </div>
        {sourceDeployResult && <div role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h3 className="font-medium text-slate-900">{tr('source_deploy_result')}</h3>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">{sourceDeployResult.deployments.map((deployment) => <li key={deployment.provider} className="break-all">{deployment.provider}: {deployment.error || `${deployment.state || 'queued'} · ${deployment.deploymentId || ''}`} {deployment.url && <a className="text-blue-700 underline" href={deployment.url} target="_blank" rel="noreferrer">{deployment.url}</a>}</li>)}</ul>
        </div>}
        {stagingDeployAccepted && selectedCommit && selectedStagingRevisionKey && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <h3 className="font-medium text-amber-950">{tr('source_staging_verify_title')}</h3>
          <p className="mt-1 break-all text-sm text-amber-900">{tr('source_staging_verify_help', { sha: selectedCommit.sha })}</p>
          <div className="mt-3 rounded-lg border border-amber-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-800">{tr('source_staging_provider_status')}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => setStagingStatusRefreshKey((current) => current + 1)}>{tr('source_staging_status_refresh')}</Button>
            </div>
            {stagingProviderStatusError && <p role="alert" className="mt-2 text-sm text-red-700">{stagingProviderStatusError}</p>}
            {stagingProviderStatus?.revisionKey === selectedStagingRevisionKey ? (
              <ul className="mt-2 space-y-2 text-sm text-slate-700">
                {stagingProviderStatus.status.deployments.map((deployment) => <li key={deployment.provider} className="break-all">
                  <span className="font-medium capitalize">{deployment.provider}</span>: {trEnum(deployment.status)} · {trEnum(deployment.state)}{deployment.sha ? ` · ${deployment.sha}` : ''}
                  {deployment.url && <> · <a className="text-blue-700 underline" href={deployment.url} target="_blank" rel="noreferrer">{deployment.url}</a></>}
                </li>)}
              </ul>
            ) : <p role="status" className="mt-2 text-sm text-slate-600">{tr('source_staging_status_checking')}</p>}
            {!providerReadinessVerified && <p role="status" className="mt-2 text-sm text-amber-900">{tr('source_staging_status_pending')}</p>}
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm text-amber-950">
            <input type="checkbox" checked={stagingVerificationConfirmed || stagingSmokeVerified} disabled={!providerReadinessVerified || stagingSmokeVerified || stagingVerificationBusy} onChange={(event) => {
              setStagingVerificationConfirmed(event.target.checked);
              setPreflightStagingRevision(null);
              setPreflight((current) => ({ ...current, 'vercel-render': null }));
            }} className="mt-1" />
            <span>{tr('source_staging_verify_checkbox', { sha: selectedCommit.sha })}</span>
          </label>
          {!stagingSmokeVerified && <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1 text-sm font-medium text-amber-950">{tr('admin_password')}
              <input type="password" autoComplete="current-password" value={stagingVerificationPassword} onChange={(event) => setStagingVerificationPassword(event.target.value)} className="mt-1 block w-full rounded-lg border border-amber-300 px-3 py-2 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100" />
            </label>
            <Button type="button" disabled={!providerReadinessVerified || !stagingVerificationConfirmed || !stagingVerificationPassword || stagingVerificationBusy} onClick={() => void verifyStagingRevision()}>
              {stagingVerificationBusy && <LoaderCircle className="animate-spin" />} {tr('source_staging_verify_action')}
            </Button>
          </div>}
          {stagingSmokeVerified && <p role="status" className="mt-3 text-sm text-emerald-800">{tr('source_staging_approval_expires', { time: formatTime(stagingApproval?.approval.expiresAt, intlLocale) })}</p>}
        </div>}
      </section>

      {showDeployConfirmation && selectedRepository && selectedCommit && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
        <section role="dialog" aria-modal="true" aria-labelledby="deployment-source-confirm-title" className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
          <h2 id="deployment-source-confirm-title" className="text-lg font-semibold text-slate-900">{tr('source_deploy')}</h2>
          <p className="mt-2 break-words text-sm text-slate-700">{tr('source_deploy_confirm', { repository: selectedRepository.fullName, branch: selectedBranch, sha: selectedCommit.sha, target: sourceTargetLabel })}</p>
          <p className="mt-2 text-xs text-slate-600">{tr('source_deploy_token_help')}</p>
          <label className="mt-4 block text-sm font-medium text-slate-800">{tr('admin_password')}
            <input type="password" autoComplete="current-password" required value={deployPassword} onChange={(event) => setDeployPassword(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
          </label>
          {sourceError && <p role="alert" className="mt-3 text-sm text-red-700">{sourceError}</p>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={sourceDeployBusy} onClick={() => { setShowDeployConfirmation(false); setDeployPassword(''); }}>{tr('cancel_action')}</Button>
            <Button type="button" disabled={sourceDeployBusy || !deployPassword} onClick={() => void deploySelectedRevision()}>{sourceDeployBusy && <LoaderCircle className="animate-spin" />} {tr('source_deploy')}</Button>
          </div>
        </section>
      </div>}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border bg-white p-4 shadow-sm sm:p-5">
          <p className="text-sm text-slate-500">{tr('mode_control_plane')}</p>
          <p className="mt-2 text-xl font-semibold text-slate-900">{loading ? tr('waiting') : status?.mode === 'tunnel' ? tr('tunnel_mode') : status?.mode === 'vercel-render' ? tr('vercel_render_mode') : tr('mode_unavailable')}</p>
          <p className="mt-1 text-xs text-slate-500">{tr('mode_description')}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm sm:p-5">
          <p className="text-sm text-slate-500">{tr('windows_runner')}</p>
          <p className={`mt-2 text-xl font-semibold ${status?.runnerOnline ? 'text-emerald-700' : status ? 'text-red-700' : 'text-slate-500'}`}>{loading ? tr('waiting') : status ? status.runnerOnline ? tr('runner_online') : tr('runner_offline') : tr('runner_unknown')}</p>
          <p className="mt-1 text-xs text-slate-500">{tr('heartbeat', { time: status ? formatTime(status.lastRunnerHeartbeatAt, intlLocale) : loading ? tr('waiting') : '—' })}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm sm:p-5">
          <p className="text-sm text-slate-500">{tr('last_job')}</p>
          <p className="mt-2 break-all text-sm font-semibold text-slate-900">{job?.id || tr('no_job')}</p>
          <p className="mt-1 text-xs text-slate-500">{job ? `${trEnum(job.action)} · ${trEnum(job.status)}` : tr('job_hint')}</p>
        </div>
      </section>

      <section className="rounded-xl border bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-slate-700" /><h2 className="text-lg font-semibold">{tr('preflight_workflow_title')}</h2></div>
        <p className="mt-1 text-sm text-slate-600">{tr('preflight_workflow_description')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {([['vercel-render', tr('vercel_render_mode')], ['tunnel', tr('tunnel_mode')]] as const).map(([mode, label]) => (
            <div key={mode} className="flex flex-col items-stretch gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="font-medium">{label}</span>
              <span className={`text-sm ${(mode === 'vercel-render' ? vercelRenderPreflight : preflight[mode]) === true ? 'text-emerald-700' : (mode === 'vercel-render' ? vercelRenderPreflight : preflight[mode]) === false ? 'text-red-700' : 'text-slate-400'}`}>
                {(mode === 'vercel-render' ? vercelRenderPreflight : preflight[mode]) === true ? tr('health_passed') : (mode === 'vercel-render' ? vercelRenderPreflight : preflight[mode]) === false ? tr('health_failed') : tr('not_checked')}
              </span>
              <Button className="w-full sm:w-auto" size="sm" variant="outline" disabled={Boolean(busy) || (mode === 'vercel-render' && !stagingSmokeVerified)} onClick={() => void runPreflight(mode)}>
                {busy === `preflight:${mode}` && <LoaderCircle className="animate-spin" />} {tr('check_health')}
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-300 bg-slate-50 p-5">
        <div className="flex items-center gap-2"><Activity className="size-5" /><h2 className="text-lg font-semibold">{tr('production_workflow_title')}</h2></div>
        <p className="mt-1 text-sm text-slate-600">{tr('production_workflow_description')}</p>
        {status?.mode === 'tunnel' && <p role="status" className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">
          {stagingDeployAccepted ? stagingSmokeVerified ? stagingPreflightPassed ? tr('source_cutover_ready', { sha: selectedCommit?.sha || '' }) : tr('source_cutover_preflight_pending') : tr('source_cutover_verify_pending') : tr('source_cutover_deploy_pending')}
        </p>}
        {!status?.switchEnabled && <p role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{tr('switch_locked')}</p>}
        {status?.mode === 'tunnel' && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>{tr('writer_handoff_warning')}</p>
          <label className="mt-3 flex items-start gap-2">
            <input type="checkbox" checked={writerHandoffConfirmed} onChange={(event) => setWriterHandoffConfirmed(event.target.checked)} disabled={Boolean(busy)} className="mt-1" />
            <span>{tr('cutover_writer_handoff_confirm')}</span>
          </label>
        </div>}
        {status?.mode === 'vercel-render' && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>{tr('writer_handoff_warning')}</p>
          <label className="mt-3 flex items-start gap-2">
            <input type="checkbox" checked={writerHandoffConfirmed} onChange={(event) => setWriterHandoffConfirmed(event.target.checked)} disabled={Boolean(busy)} className="mt-1" />
            <span>{tr('rollback_writer_handoff_confirm')}</span>
          </label>
        </div>}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Button className="w-full sm:w-auto" disabled={!cutoverReady || Boolean(busy)} onClick={() => void startCutover()}>
            {busy === 'cutover' ? <LoaderCircle className="animate-spin" /> : <ArrowLeftRight />} {tr('cutover_button')}
          </Button>
          <Button className="w-full sm:w-auto" variant="destructive" disabled={!rollbackReady || Boolean(busy)} onClick={() => void startRollback()}>
            {busy === 'rollback' ? <LoaderCircle className="animate-spin" /> : <RotateCcw />} {tr('rollback_button')}
          </Button>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b px-4 py-4 sm:px-5"><h2 className="text-lg font-semibold">{tr('audit_title')}</h2></div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-600"><tr><th className="px-5 py-3">{tr('audit_time')}</th><th className="px-5 py-3">{tr('audit_action')}</th><th className="px-5 py-3">{tr('audit_admin')}</th><th className="px-5 py-3">{tr('audit_mode_job')}</th><th className="px-5 py-3">{tr('audit_outcome')}</th></tr></thead>
            <tbody className="divide-y">
              {audit.map((event) => <tr key={event._id}><td className="px-5 py-3 whitespace-nowrap">{formatTime(event.createdAt, intlLocale)}</td><td className="px-5 py-3">{trEnum(event.action)}</td><td className="px-5 py-3">{event.actorName}</td><td className="px-5 py-3">{event.mode || '—'}{event.jobId ? ` · ${event.jobId}` : ''}{formatAuditRevision(event.revision) && <div className="break-all text-xs text-slate-500">{formatAuditRevision(event.revision)}</div>}</td><td className="px-5 py-3">{trEnum(event.outcome)}</td></tr>)}
              {audit.length === 0 && <tr><td className="px-5 py-6 text-center text-slate-500" colSpan={5}>{tr('audit_empty')}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="divide-y sm:hidden">
          {audit.map((event) => <article key={event._id} className="space-y-2 p-4 text-sm">
            <p className="font-medium text-slate-900">{trEnum(event.action)}</p>
            <p><span className="text-slate-500">{tr('audit_time')}: </span>{formatTime(event.createdAt, intlLocale)}</p>
            <p><span className="text-slate-500">{tr('audit_admin')}: </span>{event.actorName}</p>
            <p className="break-words"><span className="text-slate-500">{tr('audit_mode_job')}: </span>{event.mode || '—'}{event.jobId ? ` · ${event.jobId}` : ''}{formatAuditRevision(event.revision) && <span className="block break-all text-xs text-slate-500">{formatAuditRevision(event.revision)}</span>}</p>
            <p><span className="text-slate-500">{tr('audit_outcome')}: </span>{trEnum(event.outcome)}</p>
          </article>)}
          {audit.length === 0 && <p className="p-5 text-center text-sm text-slate-500">{tr('audit_empty')}</p>}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b px-4 py-4 sm:px-5"><h2 className="text-lg font-semibold">{tr('events_title')}</h2><p className="mt-1 text-sm text-slate-500">{tr('events_description')}</p></div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-600"><tr><th className="px-5 py-3">{tr('audit_time')}</th><th className="px-5 py-3">{tr('event')}</th><th className="px-5 py-3">{tr('event_mode_job')}</th><th className="px-5 py-3">{tr('event_actor')}</th></tr></thead>
            <tbody className="divide-y">
              {controlPlaneEvents.map((event) => <tr key={event.id}><td className="px-5 py-3 whitespace-nowrap">{formatTime(event.timestamp, intlLocale)}</td><td className="px-5 py-3">{trEnum(event.type)}{event.passed === undefined ? '' : ` · ${tr(event.passed ? 'event_passed' : 'event_failed')}`}</td><td className="px-5 py-3">{event.mode || '—'}{event.jobId ? ` · ${event.jobId}` : ''}</td><td className="px-5 py-3">{event.actorId || '—'}</td></tr>)}
              {controlPlaneEvents.length === 0 && <tr><td className="px-5 py-6 text-center text-slate-500" colSpan={4}>{tr('events_empty')}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="divide-y sm:hidden">
          {controlPlaneEvents.map((event) => <article key={event.id} className="space-y-2 p-4 text-sm">
            <p className="break-words font-medium text-slate-900">{trEnum(event.type)}{event.passed === undefined ? '' : ` · ${tr(event.passed ? 'event_passed' : 'event_failed')}`}</p>
            <p><span className="text-slate-500">{tr('audit_time')}: </span>{formatTime(event.timestamp, intlLocale)}</p>
            <p className="break-words"><span className="text-slate-500">{tr('event_mode_job')}: </span>{event.mode || '—'}{event.jobId ? ` · ${event.jobId}` : ''}</p>
            <p className="break-all"><span className="text-slate-500">{tr('event_actor')}: </span>{event.actorId || '—'}</p>
          </article>)}
          {controlPlaneEvents.length === 0 && <p className="p-5 text-center text-sm text-slate-500">{tr('events_empty')}</p>}
        </div>
      </section>
    </main>
  );
}

export default withAdminLayout(DeploymentAdminPage, { permission: 'super-admin', featureName: 'Deployment switching' });
