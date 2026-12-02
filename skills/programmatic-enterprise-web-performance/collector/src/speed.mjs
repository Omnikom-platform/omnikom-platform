// speed.mjs — site speed: PageSpeed Insights (lab) + CrUX (field). Network requests, free Google APIs.
// Keys: process.env.PSI_API_KEY / CRUX_API_KEY. Load via with-env wrapper; never printed.
const T = (o,p)=>{try{return p.reduce((a,k)=>a?.[k],o);}catch{return undefined;}};

export async function psi(url, strategy = 'mobile') {
  const key = (process.env.PSI_API_KEY||'').trim();
  if (!key) return { ok:false, blocked:'PSI_API_KEY not set' };
  const cats = ['performance','accessibility','best-practices','seo'].map(c=>'category='+c).join('&');
  const u = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url='+encodeURIComponent(url)+'&strategy='+strategy+'&'+cats+'&key='+key;
  const r = await fetch(u, { signal: AbortSignal.timeout(90000) });
  const j = await r.json();
  if (j.error) return { ok:false, err:String(j.error.message||'').slice(0,120) };
  const lr = j.lighthouseResult||{};
  const sc = n => { const s = T(lr,['categories',n,'score']); return s==null?null:Math.round(s*100); };
  const aud = k => T(lr,['audits',k,'displayValue'])||null;
  const le = o => o ? { lcp:T(o,['metrics','LARGEST_CONTENTFUL_PAINT_MS','percentile']), inp:T(o,['metrics','INTERACTION_TO_NEXT_PAINT','percentile']), cls:T(o,['metrics','CUMULATIVE_LAYOUT_SHIFT_SCORE','percentile']), overall:o.overall_category } : null;
  return { ok:true, strategy,
    scores:{ performance:sc('performance'), accessibility:sc('accessibility'), bestPractices:sc('best-practices'), seo:sc('seo') },
    lab:{ lcp:aud('largest-contentful-paint'), cls:aud('cumulative-layout-shift'), tbt:aud('total-blocking-time'), fcp:aud('first-contentful-paint'), si:aud('speed-index') },
    fieldPage: le(j.loadingExperience), fieldOrigin: le(j.originLoadingExperience) };
}

export async function crux(target, formFactor = 'PHONE') {
  const key = (process.env.CRUX_API_KEY||'').trim();
  if (!key) return { ok:false, blocked:'CRUX_API_KEY not set' };
  const body = /\/[^/]/.test(target.replace(/^https?:\/\//,'')) ? { url:target } : { origin:target };
  body.formFactor = formFactor;
  const r = await fetch('https://chromeuxreport.googleapis.com/v1/records:queryRecord?key='+key,
    { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(60000) });
  if (r.status === 404) return { ok:true, hasField:false, reason:'not enough Chrome traffic' };
  const j = await r.json();
  if (j.error) return { ok:false, err:String(j.error.message||'').slice(0,120) };
  const m = T(j,['record','metrics'])||{};
  return { ok:true, hasField:true, formFactor,
    lcp:T(m,['largest_contentful_paint','percentiles','p75']),
    inp:T(m,['interaction_to_next_paint','percentiles','p75']),
    cls:T(m,['cumulative_layout_shift','percentiles','p75']) };
}

export async function speedReport(url) {
  const origin = (url.match(/^https?:\/\/[^/]+/)||[url])[0];
  const [p, co, cu] = await Promise.all([ psi(url,'mobile'), crux(origin,'PHONE'), crux(url,'PHONE') ]);
  return { url, psiMobile:p, cruxOrigin:co, cruxPage:cu, at:new Date().toISOString() };
}
