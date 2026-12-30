/* دوالّ خالصة: تحليل النص وتقسيمه والمطابقة والتغطية */
(function (g) {
  const digits = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

  function normalize(s) {
    return String(s || '').normalize('NFKC')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  /* صيغة النص: "# " عنوان، "^ " حاشية، "〔pdf=3 print=15〕" علامة صفحة */
  function parseText(text) {
    const paras = [];
    let pdf = null, print = null, buf = [], kind = 'body';
    const flush = () => {
      const t = buf.join(' ').replace(/\s+/g, ' ').trim();
      if (t) paras.push({ id: paras.length + 1, text: t, kind, pdf, print });
      buf = []; kind = 'body';
    };
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      const m = line.match(/^〔pdf=(\d+)(?:\s+print=(\d+))?〕$/);
      if (m) { flush(); pdf = +m[1]; print = m[2] ? +m[2] : null; continue; }
      if (!line) { flush(); continue; }
      if (/^#+\s/.test(line)) { flush(); kind = 'head'; buf.push(line.replace(/^#+\s*/, '')); flush(); continue; }
      if (line.startsWith('^ ')) { flush(); kind = 'foot'; buf.push(line.slice(2)); flush(); continue; }
      buf.push(line);
    }
    flush();
    return paras;
  }

  /* خطة الأقسام: قائمة مواضع البدء [{title, from}] */
  function localPlan(paras) {
    const plan = paras.filter(p => p.kind === 'head').map(p => ({ title: p.text.slice(0, 90), from: p.id }));
    if (!plan.length || plan[0].from > 1) plan.unshift({ title: 'مستهلّ الفصل', from: 1 });
    return plan;
  }

  function sectionsFromPlan(paras, plan, maxChars = 14000) {
    const starts = [...plan].filter(p => p.from >= 1 && p.from <= paras.length).sort((a, b) => a.from - b.from);
    if (!starts.length || starts[0].from > 1) starts.unshift({ title: 'مستهلّ الفصل', from: 1 });
    const out = [];
    starts.forEach((s, i) => {
      const end = i + 1 < starts.length ? starts[i + 1].from - 1 : paras.length;
      let group = [], size = 0, part = 1;
      const push = () => {
        if (group.some(p => p.kind !== 'head'))
          out.push({ title: s.title + (part > 1 ? ` (${part})` : ''), ids: group.map(p => p.id) });
        group = []; size = 0;
      };
      for (const p of paras.slice(s.from - 1, end)) {
        if (size + p.text.length > maxChars && group.length) { push(); part++; }
        group.push(p); size += p.text.length;
      }
      push();
    });
    return out;
  }

  function quoteFound(quote, sectionParas) {
    const q = normalize(quote);
    if (q.length < 6) return false;
    const hay = normalize(sectionParas.map(p => p.text).join(' '));
    return String(quote).split(/\.{3}|…/).map(normalize).filter(Boolean).every(x => hay.includes(x));
  }

  function uncovered(result, sectionParas) {
    const seen = new Set((result.repeated || []).map(n => +digits(n)));
    for (const p of result.purposes || []) for (const n of p.paras || []) seen.add(+digits(n));
    return sectionParas.filter(p => p.kind !== 'head' && !seen.has(p.id)).map(p => p.id);
  }

  function parseJSON(s) {
    const t = String(s).replace(/```(?:json)?/g, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('لم يُرجع النموذج صيغة JSON');
    return JSON.parse(t.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1'));
  }

  const api = { digits, normalize, parseText, localPlan, sectionsFromPlan, quoteFound, uncovered, parseJSON };
  g.Core = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
