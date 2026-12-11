import { useEffect, useState } from 'react';
import { Globe, LoaderCircle, Save } from 'lucide-react';
import { toast } from 'sonner';
import { withAdminLayout } from '../../components/admin/withAdminLayout';
import { settingsAPI } from '../../lib/api';
import { useTranslation } from '../../lib/i18n';

export const getServerSideProps = async () => ({ props: {} });

function DomainAdminPage() {
  const { t, loadNamespace } = useTranslation();
  const [siteUrl, setSiteUrl] = useState('');
  const [savedSiteUrl, setSavedSiteUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await loadNamespace('admin-store-settings');
        const response = await settingsAPI.getAdmin();
        if (!active) return;
        const currentSiteUrl = response.data.branding.siteUrl || '';
        setSiteUrl(currentSiteUrl);
        setSavedSiteUrl(currentSiteUrl);
      } catch {
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [loadNamespace]);

  const saveDomain = async () => {
    setSaving(true);
    try {
      const response = await settingsAPI.update({ branding: { siteUrl } });
      const currentSiteUrl = response.data.branding.siteUrl || '';
      setSiteUrl(currentSiteUrl);
      setSavedSiteUrl(currentSiteUrl);
      toast.success(t('domain_saved', 'admin-store-settings'));
    } catch (error) {
      const message = error instanceof Error && error.message === 'INVALID_SITE_URL'
        ? t('domain_invalid', 'admin-store-settings')
        : error instanceof Error ? error.message : t('domain_save_failed', 'admin-store-settings');
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-sm text-slate-500">{t('loading_settings', 'admin-store-settings')}</div>;
  if (loadError) return <div role="alert" className="mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-950"><h1 className="text-lg font-semibold">{t('load_failed_heading', 'admin-store-settings')}</h1><p className="mt-2 leading-6">{t('load_failed_help', 'admin-store-settings')}</p><button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg border border-amber-400 px-4 py-2 font-medium hover:bg-amber-100">{t('retry', 'admin-store-settings')}</button></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-12">
      <header>
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600"><Globe className="h-5 w-5" /></div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-950">{t('domain_management_title', 'admin-store-settings')}</h1>
        <p className="mt-2 text-sm text-slate-600">{t('domain_management_subtitle', 'admin-store-settings')}</p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <label htmlFor="store-site-url" className="block text-sm font-semibold text-slate-900">{t('site_domain', 'admin-store-settings')}</label>
        <input id="store-site-url" type="text" inputMode="url" autoCapitalize="none" autoComplete="url" value={siteUrl} maxLength={300} onChange={(event) => setSiteUrl(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
        <p className="mt-2 text-sm leading-6 text-slate-600">{t('site_domain_help', 'admin-store-settings')}</p>
        <div className="mt-6 flex justify-end">
          <button type="button" onClick={() => void saveDomain()} disabled={saving || siteUrl === savedSiteUrl} className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{t('save_settings', 'admin-store-settings')}</button>
        </div>
      </section>
    </div>
  );
}

export default withAdminLayout(DomainAdminPage, { permission: 'super-admin', featureName: 'Domain management' });
