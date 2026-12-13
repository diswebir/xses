'use strict';
/** Typed HTTP errors + Persian user messages + machine codes for the API. */

class AppError extends Error {
  constructor(status, code, messageFa, details) {
    super(messageFa || code);
    this.name = 'AppError';
    this.status = status || 500;
    this.code = code || 'INTERNAL';
    this.messageFa = messageFa || 'خطای ناشناخته. لطفاً دوباره تلاش کنید.';
    this.details = details || null;
    this.expose = status < 500;
  }
  toJSON() {
    return { error: { code: this.code, message: this.messageFa, details: this.details || undefined } };
  }
}

const E = {
  badRequest: (msg, details) => new AppError(400, 'BAD_REQUEST', msg || 'درخواست نامعتبر است.', details),
  validation: (fields) => new AppError(422, 'VALIDATION', 'لطفاً خطاهای مشخص‌شده را برطرف کنید.', fields),
  unauthorized: (msg) => new AppError(401, 'UNAUTHORIZED', msg || 'ابتدا وارد حساب شوید.'),
  forbidden: (msg) => new AppError(403, 'FORBIDDEN', msg || 'اجرای این عمل برای شما مجاز نیست.'),
  notFound: (msg) => new AppError(404, 'NOT_FOUND', msg || 'مورد درخواستی یافت نشد.'),
  conflict: (msg) => new AppError(409, 'CONFLICT', msg || 'تعارض داده. احتمالاً این مورد قبلاً ثبت شده است.'),
  gone: (msg) => new AppError(410, 'GONE', msg || 'این لینک منقضی شده است.'),
  locked: (msg, details) => new AppError(423, 'LOCKED', msg || 'این حساب موقتاً قفل شده است.', details),
  quota: (msg, details) => new AppError(402, 'QUOTA_EXCEEDED', msg || 'سقف بسته اشتراک این مرکز تکمیل شده است.', details),
  expired: (msg) => new AppError(403, 'SUBSCRIPTION_EXPIRED', msg || 'اشتراک مرکز به پایان رسیده است.'),
  tooMany: (msg, retrySec) => Object.assign(new AppError(429, 'RATE_LIMITED', msg || 'تعداد درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.'), { retrySec: retrySec || 30 }),
  csrf: () => new AppError(403, 'CSRF', 'نشست امنیتی نامعتبر است. صفحه را تازه‌سازی کنید.'),
  integrity: (msg) => new AppError(400, 'INTEGRITY', msg || 'سلامت داده نشست به هم خورده است.'),
  internal: (msg) => new AppError(500, 'INTERNAL', msg || 'خطای داخلی سرور. تیم فنی مطلع شد.'),
  NotImplemented: (msg) => new AppError(501, 'NOT_IMPLEMENTED', msg || 'این قابلیت فعال نیست.')
};

function fromMysql(err) {
  if (!err) return null;
  switch (err.code) {
    case 'ER_DUP_ENTRY':
      return new AppError(409, 'DUPLICATE', 'این مقدار تکراری است و قبلاً ثبت شده.');
    case 'ER_NO_SUCH_TABLE':
      return new AppError(500, 'DB_NOT_INITIALIZED', 'پایگاه داده هنوز ساخته نشده است. مسیر /install را باز کنید.');
    case 'ER_ACCESS_DENIED_ERROR':
      return new AppError(500, 'DB_ACCESS', 'نام کاربری یا رمز پایگاه داده نادرست است.');
    case 'ER_BAD_DB_ERROR':
      return new AppError(500, 'DB_NOT_FOUND', 'نام پایگاه داده یافت نشد.');
    case 'ECONNREFUSED':
    case 'ETIMEDOUT':
    case 'ENOTFOUND':
      return new AppError(500, 'DB_CONNECT', 'اتصال به سرور MySQL ممکن نشد. آدرس و پورت را بررسی کنید.');
    case 'ER_LOCK_DEADLOCK':
      return new AppError(409, 'CONFLICT', 'تعارض هم‌زمانی؛ لطفاً دوباره تلاش کنید.');
    default:
      return null;
  }
}

/** Wraps any thrown value into an AppError with a safe, user-readable message. */
function normalize(err) {
  if (err instanceof AppError) return err;
  const mapped = fromMysql(err);
  if (mapped) return mapped;
  if (err && err.code === 'TENANT_UNSCOPED') return new AppError(500, 'TENANT_UNSCOPED', 'خطای داخلی: کوئری بدون محدودیت مرکز.');
  const status = err && (err.status || err.statusCode);
  if (status >= 400 && status < 600) return new AppError(status, 'HTTP_' + status, err.message);
  const out = new AppError(500, 'INTERNAL', 'خطای داخلی سرور رخ داد. اگر ادامه داشت با شماره پشتیبانی تماس بگیرید.');
  out.cause = err;
  return out;
}

module.exports = { AppError, E, normalize, fromMysql };
