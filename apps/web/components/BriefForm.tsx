import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { createBriefAction } from '@/app/[locale]/actions';

const KINDS = ['reel', 'video', 'post', 'article', 'podcast', 'ad', 'trailer'];

export async function BriefForm({ locale, area, orgId, fixedClientId }: { locale: string; area: 'studio' | 'portal'; orgId: string; fixedClientId?: string | null }) {
  const t = await getTranslations('brief');
  const clients = fixedClientId ? [] : await prisma.client.findMany({ where: { orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } });
  const brands = await prisma.brand.findMany({ where: { orgId, deletedAt: null, ...(fixedClientId ? { clientId: fixedClientId } : {}) } });
  const name = (r: { nameBn: string; nameEn: string }) => (locale === 'bn' ? r.nameBn : r.nameEn);
  return (
    <form action={createBriefAction.bind(null, locale, area)} className="card grid gap-4 md:grid-cols-2">
      {!fixedClientId && (
        <div>
          <label className="label" htmlFor="clientId">Client</label>
          <select className="input" id="clientId" name="clientId" required>{clients.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}</select>
        </div>
      )}
      <div>
        <label className="label" htmlFor="brandId">Brand</label>
        <select className="input" id="brandId" name="brandId"><option value="">-</option>{brands.map((b) => <option key={b.id} value={b.id}>{name(b)}</option>)}</select>
      </div>
      <div className="md:col-span-2"><label className="label" htmlFor="title">{t('title')}</label><input className="input" id="title" name="title" required minLength={2} /></div>
      <div>
        <label className="label" htmlFor="jobType">{t('jobType')}</label>
        <select className="input" id="jobType" name="jobType">{['reel', 'video', 'social', 'article', 'podcast', 'ad', 'trailer', 'book_kit'].map((k) => <option key={k}>{k}</option>)}</select>
      </div>
      <div>
        <label className="label" htmlFor="objective">{t('objective')}</label>
        <select className="input" id="objective" name="objective"><option value="">-</option>{['awareness', 'sales', 'leads', 'education'].map((k) => <option key={k}>{k}</option>)}</select>
      </div>
      <fieldset>
        <legend className="label">{t('languages')}</legend>
        <label className="mr-4"><input type="checkbox" name="languages" value="bn" defaultChecked /> বাংলা</label>
        <label><input type="checkbox" name="languages" value="en" /> English</label>
      </fieldset>
      <div><label className="label" htmlFor="channels">{t('channels')}</label><input className="input" id="channels" name="channels" placeholder="facebook, instagram, youtube" /></div>
      <div className="md:col-span-2"><label className="label" htmlFor="audience">{t('audience')}</label><input className="input" id="audience" name="audience" /></div>
      <div className="md:col-span-2"><label className="label" htmlFor="keyMessage">{t('keyMessage')}</label><textarea className="input" id="keyMessage" name="keyMessage" rows={3} /></div>
      <div><label className="label" htmlFor="tone">{t('tone')}</label><input className="input" id="tone" name="tone" /></div>
      <div><label className="label" htmlFor="budget">{t('budget')}</label><input className="input" id="budget" name="budget" inputMode="decimal" pattern="\d+(\.\d{1,2})?" /></div>
      <div><label className="label" htmlFor="deadline">{t('deadline')}</label><input className="input" id="deadline" name="deadline" type="date" /></div>
      <fieldset className="md:col-span-2">
        <legend className="label">{t('deliverables')}</legend>
        {[0, 1, 2].map((i) => (
          <div key={i} className="mb-2 grid grid-cols-4 gap-2">
            <select aria-label={t('kind')} className="input" name="d_kind" defaultValue={i === 0 ? 'reel' : ''}><option value="">-</option>{KINDS.map((k) => <option key={k}>{k}</option>)}</select>
            <input aria-label={t('format')} className="input" name="d_format" placeholder="9:16 / carousel / single" defaultValue={i === 0 ? '9:16' : ''} />
            <input aria-label="qty" className="input" name="d_qty" type="number" min={1} defaultValue={i === 0 ? 4 : 1} />
            <input aria-label={t('durationS')} className="input" name="d_duration" type="number" min={0} placeholder={t('durationS')} />
          </div>
        ))}
      </fieldset>
      <div className="md:col-span-2"><button className="btn">{t('create')}</button></div>
    </form>
  );
}
