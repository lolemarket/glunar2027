// 錄取名單先收合，按「查看更多」才展開。沒有 JavaScript 時整份都看得到。
(function () {
  Array.prototype.forEach.call(document.querySelectorAll('ul[data-preview]'), function (list, number) {
    var rest = Array.prototype.slice.call(list.children, Number(list.getAttribute('data-preview')));
    if (!rest.length) return;
    var title = list.previousElementSibling;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'more';
    list.id = 'brands-' + number;
    button.setAttribute('aria-controls', list.id);

    function draw(open) {
      rest.forEach(function (item) { item.hidden = !open; });
      button.textContent = open ? '收合' : '查看更多';
      button.setAttribute('aria-label', button.textContent + '：' + title.textContent);
      button.setAttribute('aria-expanded', String(open));
    }

    button.addEventListener('click', function () {
      var open = button.getAttribute('aria-expanded') !== 'true';
      draw(open);
      if (!open) title.scrollIntoView();  // 收合後頁面變短，帶回這一組的開頭
    });
    draw(false);
    list.parentNode.insertBefore(button, list.nextSibling);
  });
})();
