// 有期限的附註（例如銀行暫停服務）。時間一到就從畫面上拿掉，不用重新上傳頁面。
// 附註在頁面裡預設是隱藏的，還沒到期才顯示，所以過期以後打開頁面也不會閃一下。
(function () {
  var notice = document.getElementById('notice');
  if (!notice) return;
  var until = Date.parse(notice.getAttribute('data-until'));
  var timer;
  function check() {
    clearTimeout(timer);
    var left = until - Date.now();
    if (!(left > 0)) {
      notice.remove();
      return;
    }
    notice.hidden = false;
    timer = setTimeout(check, Math.min(left, 3600000));
  }
  check();
  // 手機切到別的程式時計時會停住，切回來再看一次
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
})();
