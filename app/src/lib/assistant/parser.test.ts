import { describe, expect, it } from 'vitest';
import { hasBookingSignal, parseMessage, parseName, type Catalog, type ParseContext } from './parser';

// 2026-12-20 is a Sunday.
const today = '2026-12-20';
const catalog: Catalog = {
  branches: [
    { slug: 'hawally', nameEn: 'Hawally branch', nameAr: 'فرع حولي' },
    { slug: 'jahra', nameEn: 'Jahra branch', nameAr: 'فرع الجهراء' },
  ],
  departments: [
    { slug: 'bariatric-surgery', nameEn: 'Obesity & bariatric surgery', nameAr: 'جراحة السمنة' },
    { slug: 'gastroenterology', nameEn: 'Gastroenterology, endoscopy & liver', nameAr: 'الجهاز الهضمي والمناظير والكبد' },
    { slug: 'nutrition', nameEn: 'Clinical nutrition', nameAr: 'التغذية العلاجية' },
    { slug: 'plastic-surgery', nameEn: 'Plastic & reconstructive surgery', nameAr: 'جراحة التجميل' },
    { slug: 'general-surgery', nameEn: 'General & specialist surgery', nameAr: 'الجراحة العامة' },
  ],
  doctors: [
    { id: 'd-mariam', firstName: 'Mariam', lastName: 'Al-Sabah' },
    { id: 'd-omar', firstName: 'Omar', lastName: 'Haddad' },
    { id: 'd-noor', firstName: 'Noor', lastName: 'Khalil' },
    { id: 'd-fahad', firstName: 'Fahad', lastName: 'Saleh' },
  ],
};
const parse = (text: string, extra: Partial<ParseContext> = {}) => parseMessage(text, { today, catalog, ...extra });

describe('dates', () => {
  it.each([
    ['أبي موعد باجر', '2026-12-21'],
    ['ابغى موعد بكرة', '2026-12-21'],
    ['عقب باجر', '2026-12-22'],
    ['بعد باجر الصبح', '2026-12-22'],
    ['اليوم', '2026-12-20'],
    ['I want an appointment tomorrow', '2026-12-21'],
    ['the day after tomorrow please', '2026-12-22'],
    ['abi maw3ed bukra', '2026-12-21'],
    ['الخميس', '2026-12-24'],
    ['يوم الاثنين العصر', '2026-12-21'],
    ['on Wednesday', '2026-12-23'],
    ['الأحد الجاي', '2026-12-27'],
    ['يوم 25', '2026-12-25'],
    ['٢٥ ديسمبر', '2026-12-25'],
    ['december 28', '2026-12-28'],
    ['3 january', '2027-01-03'],
  ])('%s → %s', (text, day) => {
    const p = parse(text);
    expect(p.dateFrom).toBe(day);
    expect(p.dateTo).toBe(day);
  });

  it('understands weeks and "earliest"', () => {
    expect(parse('الأسبوع الجاي')).toMatchObject({ dateFrom: '2026-12-27', dateTo: '2027-01-02' });
    expect(parse('هالاسبوع')).toMatchObject({ dateFrom: '2026-12-20', dateTo: '2026-12-26' });
    expect(parse('أقرب موعد')).toMatchObject({ anyDate: true, dateFrom: '2026-12-20' });
    expect(parse('earliest available')).toMatchObject({ anyDate: true });
  });
});

describe('time of day and exact times', () => {
  it.each([
    ['باجر الصبح', 'morning'],
    ['الظهر', 'noon'],
    ['العصر', 'afternoon'],
    ['بعد الظهر', 'afternoon'],
    ['بعد المغرب', 'evening'],
    ['بالليل', 'evening'],
    ['tomorrow morning', 'morning'],
    ['this afternoon', 'afternoon'],
  ])('%s → %s', (text, tod) => {
    expect(parse(text).timeOfDay).toBe(tod);
  });

  it.each([
    ['الساعة 11', '11:00'],
    ['الساعة ١١ الصبح', '11:00'],
    ['الساعة 3', '15:00'],
    ['الساعة 3 العصر', '15:00'],
    ['at 4 pm', '16:00'],
    ['11:30', '11:30'],
    ['9 am', '09:00'],
    ['الساعه 9', '09:00'],
  ])('%s → %s', (text, time) => {
    expect(parse(text).time).toBe(time);
  });

  it('does not read a bare number as a time', () => {
    const p = parse('2', { expecting: 'option' });
    expect(p.option).toBe(2);
    expect(p.time).toBeUndefined();
    expect(p.timeOfDay).toBeUndefined();
  });
});

describe('options and yes/no', () => {
  it.each([
    ['2', 2],
    ['٣', 3],
    ['رقم 4', 4],
    ['الثاني', 2],
    ['الأولى', 1],
    ['the second one', 2],
    ['option 5', 5],
  ])('%s → option %i', (text, n) => {
    expect(parse(text, { expecting: 'option' }).option).toBe(n);
  });

  it.each(['نعم', 'ايوه', 'ايوا', 'زين', 'تمام', 'أكيد', 'أبشر', 'ok', 'yes', 'yes please', 'confirm', 'ماشي'])('%s is yes', (t) => {
    expect(parse(t, { expecting: 'yesno' })).toMatchObject({ yes: true, no: false });
  });
  it.each(['لا', 'لأ', 'لا شكرا', 'no', 'nope', 'no thanks'])('%s is no', (t) => {
    expect(parse(t, { expecting: 'yesno' })).toMatchObject({ yes: false, no: true });
  });
});

describe('intents', () => {
  it.each([
    ['أبي أحجز موعد', 'book'],
    ['ابغى موعد عند دكتور', 'book'],
    ['I need an appointment', 'book'],
    ['abi maw3ed', 'book'],
    ['الغي موعدي', 'cancel'],
    ['ابي الغي الحجز', 'cancel'],
    ['I want to cancel my appointment', 'cancel'],
    ['ابي اغير موعدي', 'reschedule'],
    ['أجل الموعد لباجر', 'reschedule'],
    ['can I reschedule my appointment', 'reschedule'],
    ['شنو مواعيدي', 'list'],
    ['my appointments', 'list'],
    ['أبي رابط الدفع', 'pay'],
    ['send me the payment link', 'pay'],
    ['أبي أكلم موظف', 'handover'],
    ['I want to speak to a person', 'handover'],
    ['هلا والله', 'greeting'],
    ['السلام عليكم', 'greeting'],
    ['hello', 'greeting'],
    ['شكرا يعطيك العافية', 'thanks'],
    ['thank you', 'thanks'],
    ['أحتاج إسعاف', 'emergency'],
    ['عندي وجع في بطني', 'medical'],
    ['وين موقعكم', 'info'],
    ['كم سعر الكشف', 'info'],
    ['ابدأ من جديد', 'restart'],
  ])('%s → %s', (text, intent) => {
    expect(parse(text).intent).toBe(intent);
  });

  it('keeps Sunday (الأحد) from being read as "someone"', () => {
    const p = parse('أبي موعد الأحد');
    expect(p.intent).toBe('book');
    expect(p.dateFrom).toBe('2026-12-27');
  });

  it('a medical word inside a booking request stays a booking', () => {
    expect(parse('عندي ألم في المعدة وأبي موعد عند دكتور المعدة').intent).toBe('book');
  });
});

describe('catalogue matching', () => {
  it.each([
    ['أبي موعد تكميم معدة', 'bariatric-surgery'],
    ['ابغى ادخل برنامج نزول وزن', 'bariatric-surgery'],
    ['i want a sleeve consultation', 'bariatric-surgery'],
    ['ابي منظار', 'gastroenterology'],
    ['عندي قولون ابي دكتور', 'gastroenterology'],
    ['أبي أخصائي تغذية', 'nutrition'],
    ['dietitian please', 'nutrition'],
    ['أبي موعد تجميل', 'plastic-surgery'],
    ['ابي دكتور جراحة عامة', 'general-surgery'],
  ])('%s → department %s', (text, dept) => {
    expect(parse(text).department).toBe(dept);
  });

  it('matches branches in Arabic and English', () => {
    expect(parse('فرع حولي').branch).toBe('hawally');
    expect(parse('بالجهراء').branch).toBe('jahra');
    expect(parse('Jahra please').branch).toBe('jahra');
    expect(parse('hawalli').branch).toBe('hawally');
  });

  it('matches doctors by Arabic or English first name', () => {
    expect(parse('أبي موعد عند دكتور عمر').doctor).toBe('d-omar');
    expect(parse('ابي دكتورة مريم').doctor).toBe('d-mariam');
    expect(parse('with Dr Fahad').doctor).toBe('d-fahad');
    expect(parse('د. نور').doctor).toBe('d-noor');
    expect(parse('أبي موعد باجر').doctor).toBeUndefined();
  });

  it('full request in one message', () => {
    const p = parse('أبي موعد عند دكتور عمر باجر الصبح في حولي');
    expect(p).toMatchObject({ intent: 'book', doctor: 'd-omar', branch: 'hawally', dateFrom: '2026-12-21', timeOfDay: 'morning' });
    expect(hasBookingSignal(p)).toBe(true);
  });
});

describe('names', () => {
  it.each([
    ['اسمي فهد العلي', 'فهد العلي'],
    ['فاطمة', 'فاطمة'],
    ['my name is khaled al ahmad', 'Khaled Al Ahmad'],
    ["I'm Sara", 'Sara'],
  ])('%s → %s', (text, name) => {
    expect(parseName(text)).toBe(name);
  });
  it('rejects things that are not names', () => {
    expect(parseName('12345')).toBeUndefined();
    expect(parseName('أبي موعد باجر الصبح عند الدكتور عمر')).toBeUndefined();
  });
});
