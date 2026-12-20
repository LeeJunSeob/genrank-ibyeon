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
