// Casa Buztina · Espacio de alumnas · funciones compartidas
var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

var DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
var ETAPAS = [
  ['modelado', 'Modelado'], ['secando', 'Secando'], ['bizcocho', 'Bizcocho'],
  ['esmaltada', 'Esmaltada'], ['final', 'Pieza final']
];
var APLICACIONES = [
  ['inmersion', 'Inmersión'], ['brocha', 'Brocha'], ['pincel', 'Pincel'],
  ['vertido', 'Vertido'], ['aspersion', 'Aspersión']
];
var TALLERES = { torno: 'Torno', manual: 'Construcción manual' };
var METODOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'Mercado Pago', otro: 'Otro' };

function $(sel, raiz) { return (raiz || document).querySelector(sel); }
function $$(sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); }

function esc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function etiqueta(lista, valor) {
  for (var i = 0; i < lista.length; i++) if (lista[i][0] === valor) return lista[i][1];
  return valor || '';
}

// Fechas: la base guarda 'AAAA-MM-DD'
function aFecha(iso) { var p = String(iso).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function isoDe(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function hoyISO() { return isoDe(new Date()); }
function sumarDias(iso, n) { var d = aFecha(iso); d.setDate(d.getDate() + n); return isoDe(d); }
function diaSemana(iso) { var g = aFecha(iso).getDay(); return g === 0 ? 7 : g; }
function fechaCorta(iso) { if (!iso) return ''; var d = aFecha(iso); return d.getDate() + ' ' + MESES[d.getMonth()]; }
function fechaLarga(iso) {
  if (!iso) return ''; var d = aFecha(iso);
  return DIAS[diaSemana(iso)] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()] + ' ' + d.getFullYear();
}
function hora(t) { return t ? String(t).slice(0, 5) : ''; }
function cuando(ts) {
  if (!ts) return 'Nunca';
  var d = new Date(ts), min = Math.round((Date.now() - d) / 60000);
  if (min < 2) return 'Hace un momento';
  if (min < 60) return 'Hace ' + min + ' min';
  if (min < 60 * 24) return 'Hace ' + Math.round(min / 60) + ' h';
  return fechaCorta(isoDe(d)) + ' ' + d.getFullYear();
}
function dinero(n) { return '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 }); }

// Avisos
function aviso(texto, tipo) {
  var a = $('#aviso');
  if (!a) { a = document.createElement('div'); a.id = 'aviso'; a.setAttribute('role', 'status'); document.body.appendChild(a); }
  a.textContent = texto; a.className = 'visible ' + (tipo || '');
  clearTimeout(aviso._t); aviso._t = setTimeout(function () { a.className = ''; }, 4200);
}
function errorAmable(e) {
  var m = (e && (e.message || e.error_description)) || String(e);
  if (/no está dado de alta|Database error saving new user|Signups not allowed/i.test(m))
    return 'Ese correo no está dado de alta. Escríbele a Casa Buztina para que te dé acceso.';
  if (/email rate limit/i.test(m)) return 'Por ahora se alcanzó el límite de correos. Intenta de nuevo en un rato.';
  if (/security purposes|too many|rate limit/i.test(m)) return 'Espera un minuto antes de pedir otro código.';
  if (/expired|invalid.*token|otp/i.test(m)) return 'El código no es válido o ya venció. Pide uno nuevo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión. Revisa tu internet.';
  return m;
}

// Reducir fotos antes de subirlas (máx. 1600 px, JPG) → unos 200–400 KB
function reducirFoto(archivo, max, calidad) {
  max = max || 1600; calidad = calidad || 0.82;
  return new Promise(function (ok, mal) {
    var url = URL.createObjectURL(archivo), img = new Image();
    img.onload = function () {
      var e = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * e); c.height = Math.round(img.naturalHeight * e);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function (b) { b ? ok(b) : mal(new Error('No se pudo leer la foto')); }, 'image/jpeg', calidad);
    };
    img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('Ese archivo no es una foto que se pueda abrir')); };
    img.src = url;
  });
}
function idNuevo() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

async function urlsFotos(rutas) {
  if (!rutas.length) return {};
  var r = await sb.storage.from('fotos').createSignedUrls(rutas, 3600);
  var m = {}; (r.data || []).forEach(function (x) { if (x.signedUrl) m[x.path] = x.signedUrl; });
  return m;
}

async function salir() { await sb.auth.signOut(); location.href = 'index.html'; }

// Descargar como Excel (CSV que Excel abre con acentos)
function descargarCSV(nombre, filas) {
  var txt = filas.map(function (f) {
    return f.map(function (v) {
      v = v == null ? '' : String(v);
      return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(',');
  }).join('\r\n');
  var b = new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- Bitácora de piezas (la usan la alumna y la administración) ----------
// opciones: { alumnaId, editable, contenedor }
async function bitacora(op) {
  var cont = op.contenedor;
  cont.innerHTML = '<p class="cargando">Cargando piezas…</p>';
  var r = await sb.from('piezas').select('*').eq('alumna_id', op.alumnaId).order('actualizada_en', { ascending: false });
  if (r.error) { cont.innerHTML = '<p class="error">' + esc(errorAmable(r.error)) + '</p>'; return; }
  var piezas = r.data || [];
  var ids = piezas.map(function (p) { return p.id; });
  var fotos = [];
  if (ids.length) {
    var rf = await sb.from('pieza_fotos').select('*').in('pieza_id', ids).order('creada_en', { ascending: false });
    fotos = rf.data || [];
  }
  var portada = {};
  fotos.forEach(function (f) { if (!portada[f.pieza_id]) portada[f.pieza_id] = f.ruta; });
  var urls = await urlsFotos(Object.keys(portada).map(function (k) { return portada[k]; }));

  var html = '';
  if (op.editable) html += '<button type="button" class="btn" id="nueva-pieza">+ Nueva pieza</button>';
  if (!piezas.length) {
    html += '<p class="vacio">' + (op.editable ? 'Todavía no hay piezas. Agrega la primera con su foto.' : 'Todavía no hay piezas en la bitácora.') + '</p>';
  } else {
    html += '<ul class="piezas">' + piezas.map(function (p) {
      var u = urls[portada[p.id]];
      return '<li><button type="button" class="pieza" data-id="' + p.id + '">' +
        (u ? '<img src="' + esc(u) + '" alt="" loading="lazy">' : '<span class="sin-foto">Sin foto</span>') +
        '<span class="pieza-txt"><b>' + esc(p.nombre) + '</b><span class="etapa e-' + p.etapa + '">' + etiqueta(ETAPAS, p.etapa) + '</span>' +
        '<small>' + esc([p.pasta, fechaCorta(isoDe(new Date(p.actualizada_en)))].filter(Boolean).join(' · ')) + '</small></span>' +
        '</button></li>';
    }).join('') + '</ul>';
  }
  cont.innerHTML = html;
  var nueva = $('#nueva-pieza', cont);
  if (nueva) nueva.onclick = function () { fichaPieza(null, op); };
  $$('.pieza', cont).forEach(function (b) {
    b.onclick = function () { fichaPieza(piezas.find(function (p) { return p.id === b.dataset.id; }), op); };
  });
}

async function fichaPieza(pieza, op) {
  var cont = op.contenedor, ed = op.editable, nueva = !pieza;
  pieza = pieza || { nombre: '', etapa: 'modelado', tecnica: '', pasta: '', cono: '', notas: '' };
  var esmaltes = [], fotos = [], urls = {};
  if (!nueva) {
    var a = await Promise.all([
      sb.from('pieza_esmaltes').select('*').eq('pieza_id', pieza.id).order('orden'),
      sb.from('pieza_fotos').select('*').eq('pieza_id', pieza.id).order('creada_en')
    ]);
    esmaltes = a[0].data || []; fotos = a[1].data || [];
    urls = await urlsFotos(fotos.map(function (f) { return f.ruta; }));
  }
  var dis = ed ? '' : ' disabled';
  function opciones(lista, val, vacio) {
    return (vacio ? '<option value="">' + vacio + '</option>' : '') + lista.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
  }
  function filaEsmalte(e) {
    return '<li class="esmalte">' +
      '<input name="esmalte" placeholder="Esmalte" value="' + esc(e.esmalte) + '"' + dis + ' aria-label="Esmalte">' +
      '<select name="aplicacion"' + dis + ' aria-label="Forma de aplicar">' + opciones(APLICACIONES, e.aplicacion, 'Cómo') + '</select>' +
      '<input name="capas" type="number" min="1" max="9" placeholder="Capas" value="' + esc(e.capas) + '"' + dis + ' aria-label="Capas">' +
      '<input name="zona" placeholder="Zona (ej. interior)" value="' + esc(e.zona) + '"' + dis + ' aria-label="Zona">' +
      (ed ? '<button type="button" class="quitar" aria-label="Quitar esmalte">×</button>' : '') + '</li>';
  }
  var porEtapa = {};
  fotos.forEach(function (f) { (porEtapa[f.etapa] = porEtapa[f.etapa] || []).push(f); });

  cont.innerHTML =
    '<button type="button" class="volver">← Todas las piezas</button>' +
    '<form class="ficha" novalidate>' +
    '<h3>' + (nueva ? 'Nueva pieza' : esc(pieza.nombre)) + '</h3>' +
    '<label>Nombre de la pieza<input name="nombre" required maxlength="80" value="' + esc(pieza.nombre) + '" placeholder="Ej. Taza azul"' + dis + '></label>' +
    '<fieldset class="etapas"' + dis + '><legend>¿En qué etapa está?</legend>' + ETAPAS.map(function (e) {
      return '<label class="chip"><input type="radio" name="etapa" value="' + e[0] + '"' + (pieza.etapa === e[0] ? ' checked' : '') + '><span>' + e[1] + '</span></label>';
    }).join('') + '</fieldset>' +
    '<div class="dos"><label>Técnica<select name="tecnica"' + dis + '>' + opciones([['torno', 'Torno'], ['manual', 'Construcción manual']], pieza.tecnica, '—') + '</select></label>' +
    '<label>Pasta<input name="pasta" value="' + esc(pieza.pasta) + '" placeholder="Ej. Gres blanco"' + dis + '></label></div>' +
    '<fieldset><legend>Esmaltes, en el orden en que los aplicaste</legend><ul class="esmaltes">' +
    (esmaltes.length ? esmaltes : (ed ? [{}] : [])).map(filaEsmalte).join('') + '</ul>' +
    (ed ? '<button type="button" class="btn-sec" id="mas-esmalte">+ Otro esmalte</button>' : (esmaltes.length ? '' : '<p class="vacio">Sin esmaltes anotados.</p>')) +
    '</fieldset>' +
    '<label>Cono / temperatura<input name="cono" value="' + esc(pieza.cono) + '" placeholder="Ej. Cono 6"' + dis + '></label>' +
    '<label>Notas<textarea name="notas" rows="3" placeholder="Lo que quieras recordar de esta pieza"' + dis + '>' + esc(pieza.notas) + '</textarea></label>' +
    '<fieldset><legend>Fotos por etapa</legend>' +
    (nueva ? '<p class="vacio">Guarda la pieza para poder subir fotos.</p>' :
      ETAPAS.map(function (e) {
        var fs = porEtapa[e[0]] || [];
        if (!ed && !fs.length) return '';
        return '<div class="fotos-etapa"><h4>' + e[1] + '</h4><div class="fotos">' + fs.map(function (f) {
          return '<figure><a href="' + esc(urls[f.ruta] || '#') + '" target="_blank" rel="noopener"><img src="' + esc(urls[f.ruta] || '') + '" alt="' + esc(pieza.nombre + ', ' + e[1]) + '" loading="lazy"></a>' +
            (ed ? '<button type="button" class="borrar-foto" data-id="' + f.id + '" data-ruta="' + esc(f.ruta) + '" aria-label="Borrar foto">×</button>' : '') + '</figure>';
        }).join('') +
          (ed ? '<label class="subir"><input type="file" accept="image/*" multiple data-etapa="' + e[0] + '"><span>+ Foto</span></label>' : '') +
          '</div></div>';
      }).join('')) +
    '</fieldset>' +
    (ed ? '<div class="botones"><button type="submit" class="btn">Guardar</button>' +
      (nueva ? '' : '<button type="button" class="btn-peligro" id="borrar-pieza">Borrar pieza</button>') + '</div>' : '') +
    '</form>';

  $('.volver', cont).onclick = function () { bitacora(op); };
  if (!ed) return;

  var form = $('form', cont);
  $('#mas-esmalte', cont).onclick = function () {
    $('.esmaltes', cont).insertAdjacentHTML('beforeend', filaEsmalte({}));
    conectarQuitar();
  };
  function conectarQuitar() { $$('.quitar', cont).forEach(function (b) { b.onclick = function () { b.parentNode.remove(); }; }); }
  conectarQuitar();

  form.onsubmit = async function (ev) {
    ev.preventDefault();
    var f = new FormData(form);
    var datos = {
      nombre: (f.get('nombre') || '').trim(), etapa: f.get('etapa') || 'modelado',
      tecnica: f.get('tecnica') || null, pasta: f.get('pasta') || null,
      cono: f.get('cono') || null, notas: f.get('notas') || null,
      actualizada_en: new Date().toISOString()
    };
    if (!datos.nombre) { aviso('Ponle un nombre a la pieza', 'mal'); form.nombre.focus(); return; }
    var btn = $('button[type=submit]', form); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      var id = pieza.id;
      if (nueva) {
        datos.alumna_id = op.alumnaId;
        var r = await sb.from('piezas').insert(datos).select().single();
        if (r.error) throw r.error; id = r.data.id; pieza = r.data;
      } else {
        var u = await sb.from('piezas').update(datos).eq('id', id);
        if (u.error) throw u.error;
        Object.assign(pieza, datos);
      }
      var filas = $$('.esmalte', cont).map(function (li, i) {
        return {
          pieza_id: id, orden: i + 1, esmalte: $('[name=esmalte]', li).value.trim(),
          aplicacion: $('[name=aplicacion]', li).value || null,
          capas: $('[name=capas]', li).value ? +$('[name=capas]', li).value : null,
          zona: $('[name=zona]', li).value.trim() || null
        };
      }).filter(function (e) { return e.esmalte; });
      var d = await sb.from('pieza_esmaltes').delete().eq('pieza_id', id);
      if (d.error) throw d.error;
      if (filas.length) { var ins = await sb.from('pieza_esmaltes').insert(filas); if (ins.error) throw ins.error; }
      aviso('Pieza guardada', 'bien');
      fichaPieza(pieza, op);
    } catch (e) {
      aviso(errorAmable(e), 'mal'); btn.disabled = false; btn.textContent = 'Guardar';
    }
  };

  var borrar = $('#borrar-pieza', cont);
  if (borrar) borrar.onclick = async function () {
    if (!confirm('¿Borrar "' + pieza.nombre + '" y todas sus fotos? No se puede deshacer.')) return;
    var rutas = fotos.map(function (f) { return f.ruta; });
    if (rutas.length) await sb.storage.from('fotos').remove(rutas);
    var r = await sb.from('piezas').delete().eq('id', pieza.id);
    if (r.error) { aviso(errorAmable(r.error), 'mal'); return; }
    aviso('Pieza borrada'); bitacora(op);
  };

  $$('input[type=file]', cont).forEach(function (inp) {
    inp.onchange = async function () {
      var archivos = Array.prototype.slice.call(inp.files || []);
      if (!archivos.length) return;
      var etiquetaSubir = inp.nextElementSibling; etiquetaSubir.textContent = 'Subiendo…';
      try {
        for (var i = 0; i < archivos.length; i++) {
          var blob = await reducirFoto(archivos[i]);
          var ruta = op.alumnaId + '/' + pieza.id + '/' + idNuevo() + '.jpg';
          var up = await sb.storage.from('fotos').upload(ruta, blob, { contentType: 'image/jpeg' });
          if (up.error) throw up.error;
          var ins = await sb.from('pieza_fotos').insert({ pieza_id: pieza.id, etapa: inp.dataset.etapa, ruta: ruta });
          if (ins.error) throw ins.error;
        }
        await sb.from('piezas').update({ actualizada_en: new Date().toISOString() }).eq('id', pieza.id);
        aviso(archivos.length === 1 ? 'Foto subida' : archivos.length + ' fotos subidas', 'bien');
        fichaPieza(pieza, op);
      } catch (e) { aviso(errorAmable(e), 'mal'); etiquetaSubir.textContent = '+ Foto'; }
    };
  });

  $$('.borrar-foto', cont).forEach(function (b) {
    b.onclick = async function () {
      if (!confirm('¿Borrar esta foto?')) return;
      await sb.storage.from('fotos').remove([b.dataset.ruta]);
      var r = await sb.from('pieza_fotos').delete().eq('id', b.dataset.id);
      if (r.error) { aviso(errorAmable(r.error), 'mal'); return; }
      fichaPieza(pieza, op);
    };
  });
}
