'use strict';
/**
 * Declarative input validation. Returns typed values or throws 422 with a
 * field-keyed map so the UI can show inline errors.
 *
 * f = { field: {type, label, required, ...} }
 */

const { E } = require('./errors');
const ids = require('./ids');

const TYPES = {
  string(v, spec) {
    let s = v === null || v === undefined ? '' : String(v);
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    if (!s.trim()) {
      if (spec.required) throw E.validation({ [spec.name]: `${spec.label || spec.name} الزامی است.` });
      return spec.default !== undefined ? spec.default : '';
    }
    s = s.trim();
    const min = spec.min || (spec.required ? 1 : 0);
    const max = spec.max || 255;
    if (s.length < min) throw E.validation({ [spec.name]: `${spec.label || spec.name} باید حداقل ${ids.toFaDigits(min)} نویسه باشد.` });
    if (s.length > max) throw E.validation({ [spec.name]: `${spec.label || spec.name} باید حداکثر ${ids.toFaDigits(max)} نویسه باشد.` });
    if (spec.pattern && !spec.pattern.test(s)) throw E.validation({ [spec.name]: spec.message || `${spec.label || spec.name} قالب معتبری ندارد.` });
    if (spec.stripHtml) s = s.replace(/<[^>]*>/g, '');
    return s;
  },
  text(v, spec) {
    let s = v === null || v === undefined ? '' : String(v);
    if (!s.trim()) {
      if (spec.required) throw E.validation({ [spec.name]: `${spec.label || spec.name} الزامی است.` });
      return spec.default !== undefined ? spec.default : '';
    }
    if (spec.max && s.length > spec.max) throw E.validation({ [spec.name]: `حداکثر طول مجاز ${ids.toFaDigits(spec.max)} نویسه است.` });
    return spec.stripHtml === false ? s : s.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '').trim();
  },
  int(v, spec) {
    if (v === '' || v === null || v === undefined) {
      if (spec.required) throw E.validation({ [spec.name]: `${spec.label || spec.name} الزامی است.` });
      return spec.default !== undefined ? spec.default : null;
    }
    const n = Number(ids.toEnDigits(String(v)).replace(/[,_\s]/g, ''));
    if (!Number.isFinite(n) || !Number.isInteger(n)) throw E.validation({ [spec.name]: `${spec.label || spec.name} باید عدد صحیح باشد.` });
    if (spec.min !== undefined && n < spec.min) throw E.validation({ [spec.name]: `${spec.label || spec.name} نباید کمتر از ${ids.toFaDigits(spec.min)} باشد.` });
    if (spec.max !== undefined && n > spec.max) throw E.validation({ [spec.name]: `${spec.label || spec.name} نباید بیشتر از ${ids.toFaDigits(spec.max)} باشد.` });
    return n;
  },
  number(v, spec) {
    if (v === '' || v === null || v === undefined) {
      if (spec.required) throw E.validation({ [spec.name]: `${spec.label || spec.name} الزامی است.` });
      return spec.default !== undefined ? spec.default : null;
    }
    const n = Number(ids.toEnDigits(String(v)));
    if (!Number.isFinite(n)) throw E.validation({ [spec.name]: `${spec.label || spec.name} باید عدد باشد.` });
    if (spec.min !== undefined && n < spec.min) throw E.validation({ [spec.name]: `${spec.label || spec.name} نباید کمتر از ${ids.toFaDigits(spec.min)} باشد.` });
    if (spec.max !== undefined && n > spec.max) throw E.validation({ [spec.name]: `${spec.label || spec.name} نباید بیشتر از ${ids.toFaDigits(spec.max)} باشد.` });
    return n;
  },
  bool(v, spec) {
    if (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' || v === 'yes') return true;
    if (v === false || v === 0 || v === '0' || v === 'off' || v === 'false' || v === 'no' || v === '' || v === null || v === undefined) return spec.default === true;
    return spec.default === true;
  },
  enum(v, spec) {
    const s = v === null || v === undefined ? '' : String(v);
    if (!s) {
      if (spec.required) throw E.validation({ [spec.name]: `${spec.label || spec.name} الزامی است.` });
      return spec.default !== undefined ? spec.default : '';
    }
    if (!spec.values.includes(s)) throw E.validation({ [spec.name]: `${spec.label || spec.name} مقدار نامعتبری دارد.` });
    return s;
  },
  mobile(v, spec) {
    const s = TYPES.string(v, Object.assign({}, spec, { pattern: null }));
    if (!s) return '';
    const en = ids.toEnDigits(s).replace(/[-\s()]/g, '');
    if (!ids.isValidIranMobile(en)) throw E.validation({ [spec.name]: 'شماره همراه باید با ۰۹ شروع شده و ۱۱ رقم باشد.' });
    return en.startsWith('0') ? en : '0' + en.replace(/^\+?98/, '0');
  },
  national(v, spec) {
    const s = TYPES.string(v, Object.assign({}, spec, { pattern: null }));
    if (!s) return '';
    if (!ids.isValidNationalId(s)) throw E.validation({ [spec.name]: 'کد ملی معتبر نیست (۸ تا ۱۰ رقم با رقم کنترلی).' });
    return ids.normalizeNationalId(s);
  },
  date(v, spec) {
    let s = TYPES.string(v, spec);
    if (!s) return '';
    s = ids.toEnDigits(s);
    // Jalali yyyy/mm/dd or Gregorian yyyy-mm-dd
    const m = s.match(/^(\d{2,4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
    if (!m) throw E.validation({ [spec.name]: 'تاریخ را به قالب ۱۴۰۳/۰۵/۱۲ وارد کنید.' });
    let y = +m[1], mo = +m[2], d = +m[3];
    if (y < 100) y += 1300;
    const isJalali = spec.calendar !== 'gregorian' && y > 1200;
    let g;
    if (isJalali) {
      if (mo < 1 || mo > 12 || d < 1 || d > 31) throw E.validation({ [spec.name]: 'تاریخ نامعتبر است.' });
      g = ids.fromJalali(y, mo, d);
    } else {
      g = { gy: y, gm: mo, gd: d };
    }
    const dt = new Date(Date.UTC(g.gy, g.gm - 1, g.gd));
    if (Number.isNaN(dt.getTime())) throw E.validation({ [spec.name]: 'تاریخ نامعتبر است.' });
    if (spec.maxNow && dt > new Date()) throw E.validation({ [spec.name]: 'تاریخ نمی‌تواند در آینده باشد.' });
    if (spec.minDate && dt < spec.minDate) throw E.validation({ [spec.name]: 'تاریخ زودتر از حد مجاز است.' });
    if (spec.maxDate && dt > spec.maxDate) throw E.validation({ [spec.name]: 'تاریخ دیرتر از حد مجاز است.' });
    return ids.sqlDate(dt);
  },
  email(v, spec) {
    const s = TYPES.string(v, Object.assign({}, spec, { max: 190 }));
    if (!s) return '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw E.validation({ [spec.name]: 'ایمیل معتبر نیست.' });
    return s.toLowerCase();
  },
  url(v, spec) {
    const s = TYPES.string(v, Object.assign({}, spec, { max: 300 }));
    if (!s) return '';
    if (!/^https?:\/\/[^\s]+$/i.test(s)) throw E.validation({ [spec.name]: 'آدرس باید با http:// یا https:// شروع شود.' });
    return s;
  },
  password(v, spec) {
    const s = v === null || v === undefined ? '' : String(v);
    if (!s) {
      if (spec.required) throw E.validation({ [spec.name]: 'رمز عبور الزامی است.' });
      return '';
    }
    if (s.length < 8) throw E.validation({ [spec.name]: 'رمز عبور باید حداقل ۸ نویسه باشد.' });
    if (s.length > 200) throw E.validation({ [spec.name]: 'رمز عبور بسیار بلند است.' });
    const st = require('./crypto').passwordStrength(s, spec.context);
    if (spec.strong && !st.ok) throw E.validation({ [spec.name]: st.hints.join(' ') || 'رمز عبور به اندازه کافی قوی نیست.' });
    return s;
  },
  code(v, spec) {
    let s = TYPES.string(v, Object.assign({}, spec, { pattern: null }));
    if (!s) return '';
    s = ids.toEnDigits(s).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (spec.pattern && !spec.pattern.test(s)) throw E.validation({ [spec.name]: spec.message || 'قالب کد نامعتبر است.' });
    return s;
  },
  json(v, spec) {
    if (v === null || v === undefined || v === '') return spec.default !== undefined ? spec.default : null;
    if (typeof v === 'object') return v;
    try { return JSON.parse(String(v)); } catch (e) { throw E.validation({ [spec.name]: 'مقدار JSON معتبر نیست.' }); }
  },
  list(v, spec) {
    let arr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,،\s]+/).filter(Boolean) : []);
    if (!arr.length) return spec.default !== undefined ? spec.default : [];
    arr = arr.map((x) => String(x).trim()).filter(Boolean);
    if (spec.max && arr.length > spec.max) throw E.validation({ [spec.name]: `حداکثر ${ids.toFaDigits(spec.max)} مورد مجاز است.` });
    if (spec.itemPattern) {
      arr.forEach((x) => { if (!spec.itemPattern.test(x)) throw E.validation({ [spec.name]: `«${ids.truncate(x, 30)}» نامعتبر است.` }); });
    }
    return arr;
  },
  textarea(v, spec) {
    return TYPES.text(v, Object.assign({ max: 4000 }, spec));
  },
  slug(v, spec) {
    const s = TYPES.code(v, Object.assign({}, spec, { pattern: /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/i, message: 'شناسه فقط می‌تواند حرف انگلیسی کوچک، عدد و خط تیره باشد (۳ تا ۶۰ نویسه).' }));
    return s ? s.toLowerCase() : '';
  }
};

/**
 * validate(obj, schema, meta) → typed object
 * schema: { field: {type:'string', label, required, ...} }
 */
function validate(obj, schema, meta) {
  const src = obj || {};
  const out = {};
  const errs = {};
  Object.keys(schema).forEach((name) => {
    const spec = Object.assign({ name }, schema[name]);
    const raw = src[name] !== undefined ? src[name] : (src[spec.alias] !== undefined ? src[spec.alias] : undefined);
    const fn = TYPES[spec.type];
    if (!fn) { errs[name] = 'internal: unknown validator ' + spec.type; return; }
    try {
      const v = fn(raw, spec);
      if (v !== undefined) out[name] = v;
    } catch (e) {
      if (e instanceof Error && e.status === 422 && e.details) Object.assign(errs, e.details);
      else throw e;
    }
  });
  if (Object.keys(errs).length) throw E.validation(errs);
  if (meta && meta.custom) meta.custom(out, errs);
  if (meta && meta.strip) Object.keys(out).forEach((k) => { if (!meta.strip.includes(k)) delete out[k]; });
  return out;
}

// callable module: validate(body, rules)
module.exports = validate;
module.exports.validate = validate;
module.exports.TYPES = TYPES;
