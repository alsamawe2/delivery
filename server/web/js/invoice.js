// الفاتورة: معاينة داخل الصفحة وطباعة حقيقية (إيصال 80 مم أو A4)
import { esc, fmt, tstr, pad4 } from './lib.js';
import { S } from './store.js';

export const INV_CSS = `.inv{font-family:"Segoe UI",Tahoma,Arial,sans-serif;color:#111;background:#fff;width:100%;max-width:80mm;margin:0 auto;padding:12px 14px;font-size:12.5px;line-height:1.55;direction:rtl}
.inv h1{font-size:17px;margin:0;text-align:center}.inv .c{text-align:center}.inv .sub{color:#555;text-align:center;font-size:11px}.inv hr{border:0;border-top:1px dashed #888;margin:8px 0}
.inv .r{display:flex;justify-content:space-between;gap:10px;padding:1px 0}.inv .k{color:#444}.inv .v{font-weight:600;text-align:left}.inv .tot{font-size:15px;font-weight:700}
.inv .box{border:1.5px solid #111;padding:6px;margin-top:8px;text-align:center;font-weight:700}.inv .url{direction:ltr;word-break:break-all;font-size:10px;text-align:center;color:#333}
.invwrap{background:#e4e8e7;border-radius:16px;padding:12px;overflow-x:auto}`;

const money = (n) => fmt(n) + ' ' + esc(S.cfg.currency);
export const collected = (o) => (o.payment === 'prepaid' ? +o.fee || 0 : (+o.price || 0) + (+o.fee || 0));

export function invInner(o, url) {
  const c = S.cfg, d = new Date(o.createdAt);
  const r = (a, b, cls) => `<div class="r${cls ? ' ' + cls : ''}"><span class="k">${a}</span><span class="v">${b}</span></div>`;
  return `<div class="inv"><h1>${esc(c.name)}</h1>${c.address ? `<div class="sub">${esc(c.address)}</div>` : ''}${c.phone ? `<div class="sub" dir="ltr">${esc(c.phone)}</div>` : ''}
    <hr><div class="c"><b>فاتورة توصيل</b></div>${r('رقم الفاتورة', 'INV-' + pad4(o.no))}${r('التاريخ', `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${tstr(o.createdAt)}`)}${r('المحل', esc(o.shopName || '—'))}<hr>
    ${r('الزبون', esc(o.customer))}${r('الهاتف', `<bdi dir="ltr">${esc(o.phone)}</bdi>`)}${r('العنوان', esc((o.areaName || '') + (o.address ? ' - ' + o.address : '')))}<hr>
    <div>${esc(o.items).replace(/\n/g, '<br>')}</div><hr>
    ${r('سعر الطلب', money(o.price))}${r('أجرة التوصيل', money(o.fee))}${r('الإجمالي', money((+o.price || 0) + (+o.fee || 0)), 'tot')}
    <div class="box">${o.payment === 'prepaid' ? `المطلوب عند الاستلام: ${money(o.fee)}<br><span style="font-weight:400">الطلب مدفوع مسبقاً</span>` : `المطلوب عند الاستلام: ${money(collected(o))}`}</div><hr>
    ${r('المندوب', esc(o.driverName || '—'))}${url ? `<hr><div class="sub">تتبع الطلب</div><div class="url">${esc(url)}</div>` : ''}
    ${c.footer ? `<div class="c sub" style="margin-top:8px">${esc(c.footer)}</div>` : ''}</div>`;
}
export function invDoc(o, url) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة ${pad4(o.no)}</title><style>${INV_CSS}
body{margin:0;background:#fff;padding:0}@page{size:80mm auto;margin:3mm}.inv{max-width:none;padding:0}</style></head><body>${invInner(o, url)}</body></html>`;
}
export function printInvoice(o, url) {
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) return false;
  w.document.open(); w.document.write(invDoc(o, url)); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* أُغلقت */ } }, 400);
  return true;
}
export function invText(o, url) {
  const c = S.cfg;
  return `${c.name}\nفاتورة INV-${pad4(o.no)}\n${o.customer} - ${o.phone}\n${o.areaName || ''}${o.address ? ' - ' + o.address : ''}\n${o.items}\nسعر الطلب: ${fmt(o.price)} ${c.currency}\nالتوصيل: ${fmt(o.fee)} ${c.currency}\nالإجمالي: ${fmt((+o.price || 0) + (+o.fee || 0))} ${c.currency}${url ? '\nتتبع الطلب: ' + url : ''}`;
}
