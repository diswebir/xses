'use strict';
/** خطای قابل نمایش به کاربر (کد ثابت + پیام فارسی). */
class BizError extends Error {
  constructor(code, message, status = 400) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}
module.exports = { BizError };
