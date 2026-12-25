/* Decoración navideña temporal de CHET. Se apaga sola el 2 de enero de 2027 a las 00:00.
   Para retirarla antes: borra la etiqueta <script src="navidad.js"> de las páginas. */
(function () {
  'use strict';
  var FIN = new Date(2027, 0, 2);              // incluye todo el 1 de enero
  var CLAVE = 'chet_navidad_off';
  if (new Date() >= FIN) return;
  if (window.self !== window.top) return;      // en los módulos internos ya la dibuja la página principal
  try { if (localStorage.getItem(CLAVE) === '1') return; } catch (e) {}

  var css = document.createElement('style');
  css.textContent =
    '#nav-deco{position:fixed;inset:0;pointer-events:none;z-index:2147483000;overflow:hidden}' +
    '#nav-luces{position:absolute;top:env(safe-area-inset-top,0px);left:0;width:100%;height:22px;opacity:.92}' +
    '#nav-luces .b{animation:nav-brillo 4.5s ease-in-out infinite}' +
    '#nav-luces .b:nth-of-type(3n){animation-delay:1.5s}#nav-luces .b:nth-of-type(3n+1){animation-delay:3s}' +
    '@keyframes nav-brillo{0%,100%{opacity:1}50%{opacity:.45}}' +
    '.nav-copo{position:absolute;top:-10px;border-radius:50%;background:#fff;box-shadow:0 0 3px 1px rgba(92,140,180,.55);animation:nav-caer linear infinite}' +
    '@keyframes nav-caer{to{transform:translate3d(var(--dx),105vh,0)}}' +
    '#nav-saludo{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483001;' +
    'display:flex;align-items:center;gap:10px;white-space:nowrap;background:#14452f;color:#fff;border:1px solid #d9b45b;border-radius:30px;' +
    'padding:9px 10px 9px 16px;font:600 13px/1.2 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);transition:opacity .8s}' +
    '#nav-saludo button{font:inherit;font-weight:500;font-size:12px;color:#f4e3b5;background:transparent;border:1px solid rgba(217,180,91,.55);border-radius:20px;padding:5px 9px;cursor:pointer}' +
    '@media (prefers-reduced-motion:reduce){.nav-copo{display:none}#nav-luces .b{animation:none}}' +
    '@media print{#nav-deco,#nav-saludo{display:none!important}}';
  document.head.appendChild(css);

  function iniciar() {
    var deco = document.createElement('div');
    deco.id = 'nav-deco';
    deco.setAttribute('aria-hidden', 'true');

    // Guirnalda: un cable en ondas suaves con bombillos.
    var colores = ['#c8423f', '#e0b23c', '#2f8f5b', '#3f7fc1'];
    var ancho = 80, tramos = Math.ceil(Math.max(screen.width, window.innerWidth, 1200) / ancho) + 1;
    var cable = 'M0 2', luces = '';
    for (var i = 0; i < tramos; i++) {
      var x = i * ancho;
      cable += ' Q' + (x + 40) + ' 16 ' + (x + ancho) + ' 2';
      [[20, 7.3], [40, 9], [60, 7.3]].forEach(function (p, j) {
        var c = colores[(i * 3 + j) % colores.length];
        luces += '<g class="b"><rect x="' + (x + p[0] - 1.8) + '" y="' + p[1] + '" width="3.6" height="3" fill="#3d5c4a"/>' +
          '<ellipse cx="' + (x + p[0]) + '" cy="' + (p[1] + 7) + '" rx="3.2" ry="4.6" fill="' + c + '"/></g>';
      });
    }
    var w = tramos * ancho;
    deco.innerHTML = '<svg id="nav-luces" viewBox="0 0 ' + w + ' 22" preserveAspectRatio="xMinYMin slice" style="min-width:' + w + 'px">' +
      '<path d="' + cable + '" fill="none" stroke="#3d5c4a" stroke-width="1.4"/>' + luces + '</svg>';

    // Nieve: pocos copos, pequeños y lentos.
    var total = window.innerWidth < 600 ? 14 : 24;
    for (var k = 0; k < total; k++) {
      var f = document.createElement('i'), t = 2.5 + Math.random() * 3.5, d = 14 + Math.random() * 14;
      f.className = 'nav-copo';
      f.style.cssText = 'left:' + Math.random() * 100 + '%;width:' + t + 'px;height:' + t + 'px;opacity:' + (0.35 + Math.random() * 0.4) +
        ';animation-duration:' + d + 's;animation-delay:-' + Math.random() * d + 's;--dx:' + (Math.random() * 60 - 30) + 'px';
      deco.appendChild(f);
    }
    document.body.appendChild(deco);

    // Saludo breve, una vez por sesión.
    var visto = false;
    try { visto = sessionStorage.getItem('chet_navidad_saludo') === '1'; sessionStorage.setItem('chet_navidad_saludo', '1'); } catch (e) {}
    var saludo;
    function quitar() {
      deco.remove(); css.remove(); if (saludo) saludo.remove();
    }
    if (!visto) {
      var espera = document.getElementById('splash') ? 3500 : 400;
      setTimeout(function () {
        if (!deco.isConnected) return;
        saludo = document.createElement('div');
        saludo.id = 'nav-saludo';
        var texto = document.createElement('span');
        texto.textContent = new Date().getFullYear() === 2027 ? '✨ Feliz Año Nuevo' : '🎄 Felices fiestas';
        var boton = document.createElement('button');
        boton.type = 'button';
        boton.textContent = 'Quitar adornos';
        boton.onclick = function () { try { localStorage.setItem(CLAVE, '1'); } catch (e) {} quitar(); };
        saludo.appendChild(texto);
        saludo.appendChild(boton);
        document.body.appendChild(saludo);
        setTimeout(function () { saludo.style.opacity = '0'; setTimeout(function () { saludo.remove(); }, 900); }, 7000);
      }, espera);
    }

    // Si la app queda abierta, se retira al llegar la fecha.
    var reloj = setInterval(function () { if (new Date() >= FIN) { quitar(); clearInterval(reloj); } }, 60000);
  }

  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();
