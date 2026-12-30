// 「複製帳號」按鈕。沒有 JavaScript 時按鈕不會出現，帳號一樣可以長按選取。
(function () {
  var account = document.getElementById('account');
  var button = document.getElementById('copy');
  var message = document.getElementById('copied');
  if (!account || !button || !navigator.clipboard) return;
  button.hidden = false;
  button.addEventListener('click', function () {
    navigator.clipboard.writeText(account.getAttribute('data-copy')).then(
      function () { message.textContent = '已複製'; },
      function () { message.textContent = '沒有複製成功，請長按帳號選取'; }
    );
  });
})();
