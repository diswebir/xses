'use strict';
// Builds content/neo/item_bank.json from the public-domain IPIP-NEO-300 source
// (English text + key) and the Persian translation file (items_fa.txt).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'content', 'neo');
const en = JSON.parse(fs.readFileSync(path.join(root, 'source_ipip_neo_300_en.json'), 'utf8'));
const faLines = fs.readFileSync(path.join(root, 'items_fa.txt'), 'utf8')
  .split(/\r?\n/).filter(Boolean);

if (en.length !== 300) throw new Error('expected 300 English items, got ' + en.length);
if (faLines.length !== 300) throw new Error('expected 300 Persian lines, got ' + faLines.length);

const fa = new Map();
for (const line of faLines) {
  const [id, text] = line.split('\t');
  fa.set(Number(id), (text || '').trim());
}

const items = en.map((e, i) => {
  const id = i + 1;
  const text_fa = fa.get(id);
  if (!text_fa) throw new Error('missing Persian text for item ' + id);
  return {
    id,
    domain: e.domain,
    facet: e.facet,
    facet_name: e.facet_name,
    key: e.key,
    text_en: e.text,
    text_fa,
  };
});

const out = {
  test_key: 'ipip_neo_300',
  title_fa: 'آزمون شخصیت پنج‌عاملی IPIP-NEO (۳۰۰ سؤال)',
  source: 'International Personality Item Pool (IPIP-NEO-300), public domain. Persian text: local translation, requires expert review before clinical use.',
  scale: [
    { value: 1, label_fa: 'خیلی نادرست' },
    { value: 2, label_fa: 'تا حدی نادرست' },
    { value: 3, label_fa: 'نه درست نه نادرست' },
    { value: 4, label_fa: 'تا حدی درست' },
    { value: 5, label_fa: 'خیلی درست' },
  ],
  domains: {
    N: 'روان‌رنجوری', E: 'برون‌گرایی', O: 'گشودگی به تجربه',
    A: 'توافق‌پذیری', C: 'وظیفه‌شناسی',
  },
  facets: {
    N1: 'اضطراب', N2: 'خشم', N3: 'افسردگی', N4: 'خودآگاهی اجتماعی', N5: 'کنترل تکانه و پرخوری', N6: 'آسیب‌پذیری در برابر فشار',
    E1: 'دوستانه بودن', E2: 'اجتماعی بودن', E3: 'قاطعیت و رهبری', E4: 'سطح فعالیت', E5: 'هیجان‌طلبی', E6: 'شادمانی',
    O1: 'تخیل', O2: 'علایق هنری', O3: 'هیجان‌پذیری و خودآگاهی احساسی', O4: 'ماجراجویی و تنوع‌طلبی', O5: 'کنجکاوی فکری', O6: 'گشودگی ارزشی',
    A1: 'اعتماد', A2: 'صداقت و اخلاق‌مداری', A3: 'نوع‌دوستی', A4: 'همکاری', A5: 'فروتنی', A6: 'همدلی',
    C1: 'خودکارآمدی', C2: 'نظم‌جویی', C3: 'وظیفه‌مداری', C4: 'تلاش برای موفقیت', C5: 'خودانضباطی', C6: 'احتیاط',
  },
  items,
};

fs.writeFileSync(path.join(root, 'item_bank.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('item_bank.json written with', items.length, 'items');
