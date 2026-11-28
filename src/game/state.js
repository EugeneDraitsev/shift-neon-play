// Core Game State, Economy (100/day, 300/3-day rent), Insight Progression & Lore Whispers
import { clamp } from './../engine/math.js';

export const DEPARTMENTS = {
  office: {
    id: 'office',
    name: 'АРХИВ-9',
    subtitle: 'Отдел Учёта и Штемпелевания',
    tagline: 'Бланки, досье, перфокарты. Никаких вопросов к содержимому.',
    itemNoun: 'бланк',
    toolName: 'ШТЕМПЕЛЬ-РЕЗОНАТОР',
    normalTitles: ['ДОСЬЕ №44-Б', 'НАКЛАДНАЯ КВОТЫ', 'АКТ СВЕРКИ', 'ТАБЕЛЬ ЯВКИ', 'ОРДЕР ВЫДАЧИ'],
    defectTitles: ['ДОСЬЕ [ИСКАЖЕНО]', 'АКТ БЕЗ ПЕЧАТИ', 'ПРОСРОЧЕННЫЙ ОРДЕР'],
    anomalyTitles: ['ДОГОВОР С ГЛУБИНОЙ', 'ПРОТОКОЛ XIII ЧАСА', 'СПИСОК СПЯЩИХ', 'ОПИСЬ ВАШЕГО ПУЛЬСА'],
    normalLines: [
      ['СУБЪЕКТ: СМЕНЩИК-04', 'НОРМА: 100 ЕД./ЦИКЛ', 'СТАТУС: ОДОБРЕНО', 'СЕКТОР: БЛОК-В'],
      ['РАСХОД: 0.04 КВТ', 'ПОДПИСЬ: ЗАВЕРЕНА', 'СРОК: ДО 18:00', 'АРХИВ: ПОЛКА 12'],
      ['ВЕДОМОСТЬ: ЦЕЛА', 'ПЕЧАТЬ: ТРЕБУЕТСЯ', 'СВЕРКА: ОК', 'КЛАСС: СТАНДАРТ'],
    ],
    defectLines: [
      ['СУБЪЕКТ: [НЕЧИТАЕМО]', 'НОРМА: -999 ЕД.', 'СТАТУС: АННУЛИРОВАН', 'ОШИБКА ШТРИХКОДА'],
      ['ПЕЧАТЬ: ПОДДЕЛКА', 'ДАТА: 31 ФЕВРАЛЯ', 'СТАТУС: В УТИЛЬ', 'БРАК БУМАГИ'],
    ],
    anomalyLines: [
      ['ИМЯ: ТЫ ЗАБЫЛ ЕГО', 'ЦЕНА: 8 ЧАСОВ СНА', 'ОНО СМОТРИТ ЧЕРЕЗ ЛАМПУ', 'НЕ ГАСИ СВЕТ В 00:00'],
      ['ДОЛГ: ВЕЧНАЯ СМЕНА', 'ПУЛЬС: СИНХРОНИЗИРОВАН', 'СТЕНЫ ЗА СТЕКЛОМ ДЫШАТ', 'ПРИМИ ПЕЧАТЬ БЕЗДНЫ'],
      ['ОПИСЬ: 7 ПАЛЬЦЕВ', 'ЧАСЫ ИДУТ НАЗАД', 'ПОД ПОЛОМ — ЦИФЕРБЛАТ', 'ОСТАНЬСЯ ПОСЛЕ ПОЛУНОЧИ'],
    ],
  },
  factory: {
    id: 'factory',
    name: 'ЦЕХ-4',
    subtitle: 'Завод Точной Сборки Ядер',
    tagline: 'Клапаны, контуры, пайка. Не вскрывайте корпуса без допуска.',
    itemNoun: 'деталь',
    toolName: 'ПАЯЛЬНЫЙ РЕЗОНАТОР',
    normalTitles: ['ЯДРО КЛАПАНА М-4', 'КОНТУР ПИТАНИЯ', 'РЕЛЕ ДАВЛЕНИЯ', 'МОДУЛЬ ТАКТА', 'УЗЕЛ ПРИВОДА'],
    defectTitles: ['ТРЕСНУТОЕ ЯДРО', 'КОРОТКИЙ КОНТУР', 'ДЕФОРМАЦИЯ ОСИ'],
    anomalyTitles: ['ЖИВОЙ РЕЗОНАТОР', 'СЕРДЦЕ-МАХОВИК', 'ХИТИНОВЫЙ КЛАПАН', 'ЯДРО ТРИНАДЦАТОГО ЧАСА'],
    normalLines: [
      ['ДОПУСК: ±0.02 ММ', 'СМАЗКА: НОРМА', 'ДАВЛЕНИЕ: 4.2 БАР', 'КОНВЕЙЕР: ЛИНИЯ-4'],
      ['СОПРОТИВЛЕНИЕ: 12 ОМ', 'КОРПУС: ГЕРМЕТИЧЕН', 'ТЕСТ: ПРОЙДЕН', 'СБОРКА: ШТАТНАЯ'],
      ['ПРИВОД: КАЛИБРОВАН', 'ТЕМП: 60 ОБ/МИН', 'СЕРИЯ: СТАНДАРТ', 'ОТК: ДОПУЩЕНО'],
    ],
    defectLines: [
      ['ДОПУСК: ПРОБИТ', 'КОРПУС: ТРЕЩИНА', 'ТЕСТ: ПРОВАЛЕН', 'НАПРАВИТЬ В БРАК'],
      ['ЗАМЫКАНИЕ КОНТУРА', 'ПЕРЕГРЕВ +420°C', 'СТАТУС: УТИЛЬ', 'ДЕТАЛЬ ОПАСНА'],
    ],
    anomalyLines: [
      ['ВНУТРИ: БЬЁТСЯ ПУЛЬС', 'МАТЕРИАЛ: ХИТИН / ЗОЛОТО', 'ШЕСТЕРНИ ШЕПЧУТ ИМЯ', 'ПРИМИ В БЕЗДНУ'],
      ['ТЕМПЕРАТУРА: -273°C', 'ГЛАЗ ПОД КРЫШКОЙ', 'КОМБИНАТ ПЕРЕВАРИВАЕТ ВРЕМЯ', 'ОСТАНЬСЯ В 00:00'],
      ['ВИБРАЦИЯ: ЗОВ ГЛУБИНЫ', 'ЧАСТОТА: XIII ГЦ', 'КОРПУС ПОМНИТ ПРЕЖНИХ', 'СЛОМАЙ КВОТУ'],
    ],
  },
};

export const INSIGHT_WHISPERS = [
  { min: 0, text: 'Добро пожаловать на смену. Оплата строго по факту квоты.' },
  { min: 15, text: 'Вам не кажется, что лампа гудит в такт вашему пульсу?' },
  { min: 30, text: 'За стеклом стало больше колонн. Или они стали ближе...' },
  { min: 48, text: 'Аномалии платят вдвое. Бездна ценит тех, кто не отводит взгляд.' },
  { min: 65, text: 'Комбинат ничего не производит. Он собирает ваши часы.' },
  { min: 82, text: 'Стрелка вот-вот откроет Тринадцатый Час. Смотрите сквозь стекло.' },
  { min: 100, text: 'ПОЛНОЕ ОЗАРЕНИЕ. В ПОЛНОЧЬ ВЫ СМОЖЕТЕ ВОЙТИ В НАСТОЯЩУЮ СМЕНУ.' },
];

export class GameState {
  constructor() {
    this.reset('office');
  }

  reset(deptId = 'office') {
    this.phase = 'TITLE'; // TITLE, DEPT_SELECT, SHIFT, OVERTIME_CHOICE, NIGHT_SUMMARY, GLASS_SHATTER, TRUE_SHIFT_LEVEL, BOSS_FIGHT, ENDING, GAME_OVER
    this.deptId = deptId;
    this.dept = DEPARTMENTS[deptId] || DEPARTMENTS.office;

    this.day = 1;
    this.money = 35;          // Start with a little pocket cash so rent math creates immediate tension
    this.displayMoney = 35;   // Rolling display value
    this.dailyLivingCost = 100;
    this.rentAmount = 300;
    this.rentCycle = 3;

    this.insight = 0;         // 0..100
    this.displayInsight = 0;
    this.overtimesDone = 0;
    this.tasksCompleted = 0;
    this.anomaliesAccepted = 0;

    // Current shift metrics
    this.isOvertime = false;
    this.shiftDuration = 58;  // ~1 min day shift, ~46s overtime
    this.shiftTimer = 58;
    this.shiftEarnings = 0;
    this.dayEarnings = 0;
    this.combo = 0;
    this.maxCombo = 0;

    // Desk relics (up to 4 equipped)
    this.relics = [];
    this.relicCooldowns = {};
    this.activeBuffs = {
      clockSlow: 0,
      autoPerfect: 0,
      chronoSlow: 0,
      shield: 0,
    };

    // Player stats for True Shift / Boss
    this.playerHp = 100;
    this.playerMaxHp = 100;
    this.endingType = null; // 'break' | 'throne' | 'evicted'

    // Live CRT message
    this.crtMessage = INSIGHT_WHISPERS[0].text;
  }

  get daysUntilRent() {
    const rem = this.rentCycle - ((this.day - 1) % this.rentCycle);
    return rem;
  }

  get isRentDay() {
    return (this.day % this.rentCycle) === 0;
  }

  getClockFloat() {
    // Day shift: 09:00 -> 18:00 (9 hours)
    // Overtime: 18:00 -> 24:00 (6 hours)
    const frac = 1 - clamp(this.shiftTimer / Math.max(1, this.shiftDuration), 0, 1);
    if (!this.isOvertime) {
      return 9 + frac * 9;
    }
    return 18 + frac * 6;
  }

  getClockString() {
    if (this.phase === 'TRUE_SHIFT_LEVEL' || this.phase === 'BOSS_FIGHT') {
      return 'XIII:00';
    }
    const hFloat = this.getClockFloat();
    const totalMins = Math.floor(hFloat * 60);
    const hh = Math.floor(totalMins / 60) % 24;
    const mm = totalMins % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  hasRelic(id) {
    return this.relics.includes(id);
  }

  addMoney(amount) {
    this.money += amount;
    this.shiftEarnings += amount;
    this.dayEarnings += amount;
  }

  addInsight(amount) {
    const mult = this.hasRelic('geiger') ? 1.3 : 1.0;
    const prev = this.insight;
    this.insight = clamp(this.insight + amount * mult, 0, 100);
    if (Math.floor(this.insight / 20) > Math.floor(prev / 20) || (this.insight >= 100 && prev < 100)) {
      this.refreshWhisper();
    }
    return this.insight - prev;
  }

  refreshWhisper() {
    let chosen = INSIGHT_WHISPERS[0].text;
    for (const w of INSIGHT_WHISPERS) {
      if (this.insight >= w.min) chosen = w.text;
    }
    this.crtMessage = chosen;
  }

  updateBuffs(dt) {
    for (const k of Object.keys(this.activeBuffs)) {
      if (this.activeBuffs[k] > 0) this.activeBuffs[k] = Math.max(0, this.activeBuffs[k] - dt);
    }
    for (const id of Object.keys(this.relicCooldowns)) {
      if (this.relicCooldowns[id] > 0) this.relicCooldowns[id] = Math.max(0, this.relicCooldowns[id] - dt);
    }
  }
}
