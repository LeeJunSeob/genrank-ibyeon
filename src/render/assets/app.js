// 카드 종류 필터와 인용 문구 복사. 스크립트가 없어도 모든 카드와 문구는 그대로 보인다.
(function () {
  Array.prototype.slice.call(document.querySelectorAll('.expand-btn')).forEach(function (btn) {
    var target = document.getElementById(btn.getAttribute('aria-controls'));
    if (!target) return;
    btn.hidden = false;
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!open));
      target.classList.toggle('clamp', open);
      btn.textContent = open ? '발췌 펼치기' : '발췌 접기';
    });
  });

  // 1위 교체 칸 판: 가리킨 자리에서 가장 가까운 바뀐 칸의 내용을 아래 줄에 적는다. 같은 내용은 표로도 볼 수 있다.
  var map = document.querySelector('.wall-map');
  var read = document.querySelector('.wall-read');
  if (map && read) {
    var cells = Array.prototype.slice.call(map.querySelectorAll('[data-n]'));
    var on = cells.filter(function (c) { return c.classList.contains('on'); });
    on.forEach(function (c, i) { c.style.setProperty('--d', (0.2 + (i / on.length) * 0.9).toFixed(2) + 's'); });
    var current = null;
    var pickCell = function (e) {
      var best = null;
      var bestD = 26 * 26;
      cells.forEach(function (c) {
        var r = c.getBoundingClientRect();
        var dx = r.left + r.width / 2 - e.clientX;
        var dy = r.top + r.height / 2 - e.clientY;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = c; }
      });
      if (!best || best === current) return;
      if (current) current.classList.remove('at');
      current = best;
      best.classList.add('at');
      var name = document.createElement('b');
      name.textContent = best.getAttribute('data-n');
      var now = best.getAttribute('data-now');
      var prev = best.getAttribute('data-prev');
      var text = now ? '. 지난주 1위 ' + (prev || '순위표 아래로 밀려남') + ', 이번 주 1위 ' + now + '.' : '. 1위는 그대로이고 다른 변화로 카드에 올랐습니다.';
      read.textContent = '';
      read.appendChild(name);
      read.appendChild(document.createTextNode(text));
      if (best.href) {
        var link = document.createElement('a');
        link.href = best.href;
        link.textContent = '카드 보기';
        read.appendChild(document.createTextNode(' '));
        read.appendChild(link);
      }
    };
    map.addEventListener('pointermove', pickCell);
    map.addEventListener('pointerdown', pickCell);
  }

  var filters = document.querySelector('.filters');
  if (filters) {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.card'));
    var empty = document.querySelector('.filter-empty');
    var buttons = Array.prototype.slice.call(filters.querySelectorAll('button'));
    filters.hidden = false;

    var apply = function (kind) {
      var shown = 0;
      cards.forEach(function (card) {
        var match = kind === 'all' || card.getAttribute('data-kind') === kind;
        card.hidden = !match;
        if (match) shown++;
      });
      buttons.forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === kind));
      });
      if (empty) empty.hidden = shown !== 0;
      try {
        if (kind === 'all') history.replaceState(null, '', location.pathname);
        else history.replaceState(null, '', '#' + kind);
      } catch (e) {}
    };

    buttons.forEach(function (b) {
      b.addEventListener('click', function () {
        apply(b.getAttribute('data-kind'));
      });
    });
    var initial = location.hash.replace('#', '');
    if (buttons.some(function (b) { return b.getAttribute('data-kind') === initial; })) apply(initial);
  }

  Array.prototype.slice.call(document.querySelectorAll('.copy-btn')).forEach(function (btn) {
    btn.hidden = false;
    var status = document.getElementById(btn.getAttribute('data-status'));
    var source = document.getElementById(btn.getAttribute('data-target'));
    btn.addEventListener('click', function () {
      var text = source ? source.textContent.trim() : '';
      var done = function (ok) {
        if (status) status.textContent = ok ? '복사했습니다.' : '복사하지 못했습니다. 문구를 직접 선택해 복사해 주십시오.';
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallback(text)); });
      } else {
        done(fallback(text));
      }
    });
  });

  function fallback(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'absolute';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }
})();
