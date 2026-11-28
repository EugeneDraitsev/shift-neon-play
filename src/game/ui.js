// Diegetic HUD, Floating World-Space Juice Text, Choice Modals, Night Ledger & Relic Shop
import { RELICS, getRelicById } from './relics.js';
import { clamp, projectToScreen } from '../engine/math.js';

export class UIController {
  constructor() {
    this.$ = (id) => document.getElementById(id);

    this.hudTop = this.$('hud-top');
    this.hudBottom = this.$('hud-bottom');
    this.modalLayer = this.$('modal-layer');
    this.floatLayer = this.$('float-layer');
    this.fpsToast = this.$('fps-toast');

    this.screens = {
      title: this.$('screen-title'),
      dept: this.$('screen-dept'),
      choice: this.$('screen-choice'),
      night: this.$('screen-night'),
      ending: this.$('screen-ending'),
    };

    this.relicBar = this.$('relic-bar');
    this.combatStats = this.$('combat-stats');
    this.bossHpWrap = this.$('boss-hp-wrap');
    this.hudWhisper = this.$('hud-whisper');

    this._lastRelicSig = '';
  }

  showScreen(name) {
    for (const [k, el] of Object.entries(this.screens)) {
      el.classList.toggle('hidden', k !== name);
    }
    this.modalLayer.classList.toggle('hidden', !name);
  }

  setHudVisible(visible, combatMode = false, bossMode = false) {
    this.hudTop.classList.toggle('hidden', !visible);
    this.hudBottom.classList.toggle('hidden', !visible);
    this.combatStats.classList.toggle('hidden', !combatMode);
    this.bossHpWrap.classList.toggle('hidden', !bossMode);
    this.hudWhisper.classList.toggle('hidden', bossMode);
  }

  spawnFloatingText(text, worldPos, viewProj, width, height, color = '#ffd25a') {
    let sx = width * 0.5, sy = height * 0.42;
    if (worldPos && viewProj) {
      const p = projectToScreen(worldPos, viewProj, width, height);
      if (p) { sx = clamp(p.x, 80, width - 80); sy = clamp(p.y, 70, height - 90); }
    }
    const el = document.createElement('div');
    el.className = 'floating-text';
    el.textContent = text;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    el.style.color = color;
    this.floatLayer.appendChild(el);
    setTimeout(() => el.remove(), 980);
  }

  updateHud(state, boss, trueShift, onRelicClick) {
    this.$('hud-day').textContent = `ДЕНЬ ${state.day}`;
    this.$('hud-clock').textContent = state.getClockString();

    const modeEl = this.$('hud-mode');
    if (state.phase === 'TRUE_SHIFT_LEVEL' || state.phase === 'BOSS_FIGHT') {
      modeEl.textContent = 'НАСТОЯЩАЯ СМЕНА';
      modeEl.className = 'hud-mode eldritch';
    } else if (state.isOvertime) {
      modeEl.textContent = 'ОВЕРТАЙМ ×1.9';
      modeEl.className = 'hud-mode overtime';
    } else {
      modeEl.textContent = `${state.dept.name} // СМЕНА`;
      modeEl.className = 'hud-mode';
    }

    // Shift timer bar
    const shiftBar = this.$('hud-shift-bar');
    if (state.phase === 'SHIFT') {
      const pct = clamp(1 - state.shiftTimer / Math.max(1, state.shiftDuration), 0, 1) * 100;
      shiftBar.style.width = `${pct.toFixed(1)}%`;
      shiftBar.style.background = state.isOvertime ? '#d93b30' : '#e5ae42';
    } else {
      shiftBar.style.width = '100%';
      shiftBar.style.background = '#2ce6b5';
    }

    // Money & Combo
    this.$('hud-money').textContent = `${Math.round(state.displayMoney)} ¤`;
    const comboEl = this.$('hud-combo');
    if (state.combo >= 2 && state.phase === 'SHIFT') {
      comboEl.textContent = `КОМБО ×${state.combo}`;
      comboEl.classList.remove('hidden');
    } else {
      comboEl.classList.add('hidden');
    }

    // Rent countdown
    const rentEl = this.$('hud-rent-info');
    const dRent = state.daysUntilRent;
    rentEl.innerHTML = dRent <= 1
      ? `<span class="urgent">АРЕНДА -${state.rentAmount} ¤ СЕГОДНЯ!</span>`
      : `АРЕНДА <strong>-${state.rentAmount} ¤</strong> через ${dRent} дн.`;

    // Insight bar
    const insInt = Math.round(state.displayInsight);
    this.$('hud-insight-label').textContent = insInt >= 100 ? 'ОЗАРЕНИЕ 100% // ПОЛНОЕ' : `ОЗАРЕНИЕ ${insInt}%`;
    this.$('hud-insight-fill').style.width = `${clamp(state.displayInsight, 0, 100)}%`;

    // Center Whisper or Boss HP
    if (state.phase === 'BOSS_FIGHT' && boss) {
      const pct = clamp((boss.hp / boss.maxHp) * 100, 0, 100);
      this.$('boss-hp-fill').style.width = `${pct.toFixed(1)}%`;
      const phaseNames = [
        '',
        'ФАЗА I — ПРОВЕРКА КВОТЫ (бей по глазам на кольцах!)',
        'ФАЗА II — СВЕРХУРОЧНАЯ КАРА (разбей 3 Кристалла Долга!)',
        'ФАЗА III — ТРИНАДЦАТЫЙ ЧАС (Око Вечности открыто!)',
        'ФИНАЛ — ПОСТАВЬ ПЕЧАТЬ РАСТОРЖЕНИЯ!',
      ];
      this.$('boss-phase-sub').textContent = boss.bannerTimer > 0 ? boss.bannerText : phaseNames[boss.phase];
    } else if (state.phase === 'TRUE_SHIFT_LEVEL' && trueShift) {
      const broken = trueShift.monoliths.filter(m => !m.alive).length;
      this.hudWhisper.textContent = trueShift.loreTimer > 0
        ? trueShift.loreMessage
        : (trueShift.portalOpen
          ? 'ВРАТА ТРИНАДЦАТОГО ЧАСА ОТКРЫТЫ — ИДИ ВПЕРЁД В ПОРТАЛ!'
          : `ПЕЧАТИ КВОТЫ РАЗБИТО: ${broken} / 3 — ПРОБИВАЙСЯ ВПЕРЁД ПО КОРИДОРУ`);
    } else {
      this.hudWhisper.textContent = state.crtMessage;
    }

    // Combat HP
    if (state.phase === 'TRUE_SHIFT_LEVEL' || state.phase === 'BOSS_FIGHT') {
      const hpPct = clamp((state.playerHp / state.playerMaxHp) * 100, 0, 100);
      this.$('player-hp-fill').style.width = `${hpPct}%`;
      this.$('player-hp-fill').style.background = hpPct < 30 ? '#ff4a40' : '#2ce6b5';
      this.$('player-hp-num').textContent = `${Math.ceil(state.playerHp)} / ${state.playerMaxHp}`;
      this.fpsToast.classList.toggle('hidden', Boolean(trueShift?.pointerLocked));
    } else {
      this.fpsToast.classList.add('hidden');
    }

    // 3D Desk Relics Bar
    this._syncRelicBar(state, onRelicClick);
  }

  _syncRelicBar(state, onRelicClick) {
    const sig = state.relics.join(',');
    if (sig !== this._lastRelicSig) {
      this._lastRelicSig = sig;
      this.relicBar.innerHTML = '';
      state.relics.forEach((id, idx) => {
        const r = getRelicById(id);
        if (!r) return;
        const btn = document.createElement('button');
        btn.className = 'relic-slot';
        btn.dataset.relicId = id;
        btn.style.borderBottomColor = r.color;
        btn.innerHTML = `
          <span class="relic-key">[${idx + 1}] РЕЛИКТ</span>
          <strong class="relic-short">${r.short}</strong>
          <span class="relic-cd" id="rcd-${id}">ГОТОВ</span>
        `;
        btn.addEventListener('click', () => onRelicClick(id));
        this.relicBar.appendChild(btn);
      });
    }

    for (const id of state.relics) {
      const cd = state.relicCooldowns[id] || 0;
      const cdEl = this.$(`rcd-${id}`);
      const slot = this.relicBar.querySelector(`[data-relic-id="${id}"]`);
      if (cdEl && slot) {
        if (cd > 0.05) {
          cdEl.textContent = `${Math.ceil(cd)}с`;
          slot.classList.add('cooldown');
        } else {
          cdEl.textContent = 'ГОТОВ';
          slot.classList.remove('cooldown');
        }
      }
    }
  }

  // Show 18:00 Overtime Choice OR 00:00 Midnight Choice (with True Shift unlock at 100% Insight!)
  showShiftChoice(state, { isMidnight, onOvertime, onGoHome, onTrueShift }) {
    this.showScreen('choice');
    const tag = this.$('choice-tag');
    const title = this.$('choice-title');
    const ledger = this.$('choice-ledger');
    const whisper = this.$('choice-whisper');
    const btns = this.$('choice-buttons');

    const totalNeedToday = state.dailyLivingCost + (state.isRentDay ? state.rentAmount : 0);
    const short = totalNeedToday - Math.round(state.money);

    if (!isMidnight) {
      tag.textContent = `18:00 — ГУДОК КОНЦА СМЕНЫ // ДЕНЬ ${state.day}`;
      title.textContent = 'ДНЕВНАЯ СМЕНА ЗАВЕРШЕНА';
    } else {
      tag.textContent = state.insight >= 100
        ? '00:00 — ПОЛНОЕ ОЗАРЕНИЕ // ПОРОГ ТРИНАДЦАТОГО ЧАСА'
        : `00:00 — КОНЕЦ ОВЕРТАЙМА // ДЕНЬ ${state.day}`;
      title.textContent = state.insight >= 100 ? 'ЗА СТЕКЛОМ ПРОСЫПАЕТСЯ ЗАЛ' : 'ПОЛНОЧЬ. КОМБИНАТ СТИХАЕТ.';
    }

    ledger.innerHTML = `
      <div class="ledger-line"><span>Заработано за эту смену:</span><span class="gold">+${Math.round(state.shiftEarnings)} ¤</span></div>
      <div class="ledger-line"><span>Текущий баланс:</span><span class="gold">${Math.round(state.money)} ¤</span></div>
      <div class="ledger-line"><span>Обязательно сегодня (жизнь${state.isRentDay ? ' + АРЕНДА!' : ''}):</span><span class="neg">-${totalNeedToday} ¤</span></div>
      <div class="ledger-line total">
        <span>Прогноз после ночи:</span>
        <span class="${short > 0 ? 'neg' : 'pos'}">${short > 0 ? `НЕ ХВАТАЕТ ${short} ¤!` : `ОСТАТОК +${-short} ¤`}</span>
      </div>
    `;

    if (state.insight >= 100 && isMidnight) {
      whisper.textContent = '«Ты видишь швы реальности. Бронестекло дрожит от дыхания Хронофага. Останься на 00:01 — и закончи эту смену навсегда.»';
      whisper.classList.remove('hidden');
    } else if (!isMidnight && state.insight >= 25) {
      whisper.textContent = '«После 18:00 свет в зале гаснет. Но оплата почти вдвое выше... и в бумагах прячется правда.»';
      whisper.classList.remove('hidden');
    } else {
      whisper.classList.add('hidden');
    }

    btns.innerHTML = '';

    if (isMidnight && state.insight >= 100) {
      const bTrue = document.createElement('button');
      bTrue.id = 'btn-true-shift';
      bTrue.className = 'btn-eldritch';
      bTrue.innerHTML = `00:01 // ВОЙТИ В НАСТОЯЩУЮ СМЕНУ<span class="btn-sub">Разбить стекло · 3D-уровень «Тринадцатый Час» · Финальный босс Хронофаг</span>`;
      bTrue.addEventListener('click', onTrueShift);
      btns.appendChild(bTrue);
    }

    if (!isMidnight) {
      const bOt = document.createElement('button');
      bOt.id = 'btn-overtime';
      bOt.className = 'btn-overtime';
      bOt.innerHTML = `ОСТАТЬСЯ НА ОВЕРТАЙМ (18:00 → 00:00)<span class="btn-sub">Оплата ×1.92 · Аномалии · +Озарение (+34%+)</span>`;
      bOt.addEventListener('click', onOvertime);
      btns.appendChild(bOt);
    }

    const bHome = document.createElement('button');
    bHome.id = 'btn-go-home';
    bHome.className = isMidnight && state.insight < 100 ? 'btn-primary' : 'btn-secondary';
    bHome.innerHTML = isMidnight
      ? `ВЕРНУТЬСЯ ДОМОЙ И ОПЛАТИТЬ СЧЕТА (-${totalNeedToday} ¤)`
      : `УЙТИ ДОМОЙ СЕЙЧАС (-${totalNeedToday} ¤)`;
    bHome.addEventListener('click', onGoHome);
    btns.appendChild(bHome);
  }

  // Show Night Ledger + 3D Desk Relic Shop (between days)
  showNightSummary(state, { paidLiving, paidRent, onBuyRelic, onNextDay }) {
    this.showScreen('night');
    this.$('night-tag').textContent = `НОЧНОЙ РАСЧЁТ // КОНЕЦ ДНЯ ${state.day}`;
    this.$('night-title').textContent = paidRent ? 'АРЕНДА ОПЛАЧЕНА. ВЫ ВЫЖИЛИ.' : 'СЧЕТА ОПЛАЧЕНЫ';

    const ledger = this.$('night-ledger');
    ledger.innerHTML = `
      <div class="ledger-line"><span>Заработано за День ${state.day}:</span><span class="gold">+${Math.round(state.dayEarnings)} ¤</span></div>
      <div class="ledger-line"><span>Еда, проезд и коммуналка:</span><span class="neg">-${paidLiving} ¤</span></div>
      ${paidRent ? `<div class="ledger-line"><span>ВЫПЛАТА ПО АРЕНДЕ (цикл 3 дня):</span><span class="neg">-${paidRent} ¤</span></div>` : ''}
      <div class="ledger-line total"><span>Остаток на утро Дня ${state.day + 1}:</span><span class="gold">${Math.round(state.money)} ¤</span></div>
      <div class="ledger-line"><span>Уровень Озарения:</span><span class="pos">${Math.round(state.insight)}%</span></div>
    `;

    this._renderShop(state, onBuyRelic);

    const nextBtn = this.$('btn-next-day');
    nextBtn.textContent = `ЛЕЧЬ СПАТЬ → ДЕНЬ ${state.day + 1}`;
    nextBtn.onclick = onNextDay;
  }

  _renderShop(state, onBuyRelic) {
    this.$('shop-slots-info').textContent = `СЛОТЫ НА СТОЛЕ: ${state.relics.length} / 4`;
    const grid = this.$('relic-shop-grid');
    grid.innerHTML = '';

    const available = RELICS.filter(r => !state.relics.includes(r.id) && state.insight >= r.minInsight);
    const display = available.slice(0, 3);

    if (display.length === 0 || state.relics.length >= 4) {
      grid.innerHTML = `<div class="shop-item"><span class="shop-item-desc">${state.relics.length >= 4 ? 'Все 4 слота вашего 3D-стола заняты реликтами.' : 'Новые реликты откроются с ростом Озарения.'}</span></div>`;
      return;
    }

    for (const r of display) {
      const card = document.createElement('div');
      card.className = 'shop-item';
      const canAfford = state.money >= r.cost && state.relics.length < 4;
      card.innerHTML = `
        <div>
          <div class="shop-item-name" style="color:${r.color}">${r.name}</div>
          <p class="shop-item-desc">${r.desc}</p>
        </div>
        <button class="shop-buy-btn" ${canAfford ? '' : 'disabled'}>ПОСТАВИТЬ НА СТОЛ · ${r.cost} ¤</button>
      `;
      card.querySelector('button').addEventListener('click', () => {
        if (onBuyRelic(r)) {
          this.$('night-ledger').querySelector('.total .gold').textContent = `${Math.round(state.money)} ¤`;
          this._renderShop(state, onBuyRelic);
        }
      });
      grid.appendChild(card);
    }
  }

  // Boss Defeated: Choose between 2 Endings, OR show final ending / Game Over!
  showVictoryChoice(state, { onEndingBreak, onEndingThrone }) {
    this.showScreen('ending');
    this.$('ending-tag').textContent = '00:00 — КОНТРАКТ НА ГРАНИ РАЗРЫВА';
    this.$('ending-title').textContent = 'ХРОНОФАГ УСМИРЁН';
    this.$('ending-body').textContent =
      'Гигантский Циферблат треснул пополам. В тишине зала на обсидиановом полу лежит золотая Корона Смены, а за вашей спиной впервые за годы виднеется настоящий рассвет. Что вы выберете?';

    this._renderEndingStats(state);
    const act = this.$('ending-actions');
    act.innerHTML = '';

    const b1 = document.createElement('button');
    b1.className = 'btn-primary';
    b1.innerHTML = `РАСТОРГНУТЬ КОНТРАКТ И ВЫЙТИ НА РАССВЕТ<span class="btn-sub">Концовка I: Свобода</span>`;
    b1.onclick = onEndingBreak;
    act.appendChild(b1);

    const b2 = document.createElement('button');
    b2.className = 'btn-eldritch';
    b2.innerHTML = `НАДЕТЬ КОРОНУ И ЗАНЯТЬ КРЕСЛО УПРАВЛЯЮЩЕГО<span class="btn-sub">Концовка II: Новый Архитектор Смены</span>`;
    b2.onclick = onEndingThrone;
    act.appendChild(b2);
  }

  showFinalEnding(state, type, onRestart) {
    this.showScreen('ending');
    const tag = this.$('ending-tag');
    const title = this.$('ending-title');
    const body = this.$('ending-body');

    if (type === 'break') {
      tag.textContent = 'КОНЦОВКА I // СВОБОДА';
      title.textContent = 'СМЕНА ОКОНЧЕНА НАВСЕГДА';
      body.textContent =
        'Печать «УВОЛЕН» прожигает обсидиан до самого основания. Колонны-рёбра рассыпаются в тёплую утреннюю пыль. Вы выходите из проходной Комбината в 06:01 — часы снова идут вперёд, воздух пахнет дождём, а в кармане не звенит ни единого долгового талона.';
    } else if (type === 'throne') {
      tag.textContent = 'КОНЦОВКА II // АРХИТЕКТОР XIII ЧАСА';
      title.textContent = 'ДОБРО ПОЖАЛОВАТЬ В ПРАВЛЕНИЕ';
      body.textContent =
        'Вы опускаете латунную Корону на голову. Стены Комбината благодарно смыкаются вокруг вас, и сквозь бронестекло вы видите ряды новых сменщиков, склонившихся над бланками и деталями. Аренда скоро подойдёт к сроку. Все они останутся на овертайм.';
    } else {
      tag.textContent = 'ПРОТОКОЛ ВЫСЕЛЕНИЯ // ДОЛГ НЕ ПОГАШЕН';
      title.textContent = 'ПЕРЕВОД В РАСХОДНЫЙ АКТИВ';
      body.textContent =
        'Вы не смогли закрыть обязательный платёж. Дверь вашей комнаты запечатали до рассвета, а Комбинат любезно предоставил вам бессрочное рабочее место за бронестеклом — без зарплаты, без сна и без конца смены.';
    }

    this._renderEndingStats(state);
    const act = this.$('ending-actions');
    act.innerHTML = '';
    const btn = document.createElement('button');
    btn.className = 'btn-primary';
    btn.textContent = 'НАЧАТЬ НОВУЮ СМЕНУ';
    btn.onclick = onRestart;
    act.appendChild(btn);
  }

  _renderEndingStats(state) {
    this.$('ending-stats').innerHTML = `
      <div class="stat-cell"><span>ПРОЖИТО ДНЕЙ</span><strong>${state.day}</strong></div>
      <div class="stat-cell"><span>ЗАДАНИЙ / ОВЕРТАЙМОВ</span><strong>${state.tasksCompleted} / ${state.overtimesDone}</strong></div>
      <div class="stat-cell"><span>ОЗАРЕНИЕ / МАКС. КОМБО</span><strong>${Math.round(state.insight)}% / ×${state.maxCombo}</strong></div>
    `;
  }
}
