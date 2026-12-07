import { presupuestos } from './presupuestos.js';
import { avatar } from './avatares.js';
function elemento(tipo, texto='') {
  const nodo = document.createElement(tipo);
  nodo.textContent = texto;
  nodo.style.overflowWrap = 'anywhere';
  return nodo;
}

function campo(tarjeta, texto) {
  const label=elemento('label',texto);
  const entrada=elemento('textarea');
  entrada.maxLength=600;
  entrada.rows=3;
  entrada.style.cssText='display:block;width:100%;box-sizing:border-box;margin:8px 0';
  label.append(entrada);
  tarjeta.append(label);
  return entrada;
}

function evaluar(tarjeta,s) {
  const rol=state.usuarioActual.tipo_usuario;
  for (const autor of ['cliente','profesional']) {
    const nota=s['ph_'+autor+'_nota'];
    if (nota) tarjeta.append(resenaGuardada(`Reseña escrita por el ${autor} · ${nota}/5 ★ ${s['ph_'+autor+'_texto'] || ''}`));
  }
  if (s['ph_'+rol+'_nota']) return;
  const panel=elemento('details');
  const cliente=rol==='cliente';
  panel.append(elemento('summary',cliente?'Evaluar al profesional':'Evaluar al cliente'),
    elemento('p',(cliente?'Tu nota y comentario serán públicos.':'Solo ustedes dos podrán ver esta evaluación.')+
      ' Evita incluir datos personales. Una vez enviada, no podrás editarla.'));
  const form=elemento('form');
  const nota=elemento('select');
  nota.required=true;
  nota.setAttribute('aria-label','Calificación');
  nota.add(new Option('Elige una nota',''));
  for(let i=1;i<=5;i++) nota.add(new Option(i+' de 5 · '+'★'.repeat(i),i));
  form.append(nota);
  const comentario=campo(form,'Comentario opcional (hasta 600 caracteres)');
  const enviar=elemento('button','Enviar reseña');
  enviar.className='boton';
  const aviso=elemento('p');
  aviso.setAttribute('role','status');
  form.append(enviar,aviso);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(enviar.disabled) return;
    enviar.disabled=true;
    const datos={nota:Number(nota.value),comentario:comentario.value.trim()};
    try {
      await api('/api/solicitudes/'+s.id_solicitud+'/resena',{method:'POST',body:JSON.stringify(datos)});
      panel.replaceWith(resenaGuardada(`Tu reseña fue guardada · ${datos.nota}/5 ★ ${datos.comentario}`));
    } catch(error) { aviso.textContent=error.message; enviar.disabled=false; }
  };
  panel.append(form);
  tarjeta.append(panel);
}
import { state } from './state.js';
import { $, api, mensaje } from './core.js';

async function actualizarEstadoSolicitud(idSolicitud, nuevoEstado, botones, comentario) {
  if (!state.usuarioActual || state.usuarioActual.tipo_usuario !== 'profesional') return;
  if (nuevoEstado === 'rechazada' && !window.confirm('¿Rechazar esta solicitud?')) return;
  const turnoSesion = state.sessionEpoch;
  botones.forEach((boton) => { boton.disabled = true; });
  try {
    const respuesta = await api(`/api/solicitudes/${encodeURIComponent(idSolicitud)}/estado`, {
      method: 'PATCH', body: JSON.stringify({ estado: nuevoEstado, comentario })
    });
    if (turnoSesion !== state.sessionEpoch) return;
    mensaje(`Solicitud #${idSolicitud}: ${respuesta.estado}.`);
    await cargarRegistros();
  } catch (error) {
    if (turnoSesion !== state.sessionEpoch) return;
    mensaje(error.message, true);
    await cargarRegistros();
  }
}

$('filtro-estado-solicitudes').addEventListener('change', () => {
  void cargarRegistros();
});

export async function cargarRegistros() {
  const lista = $('lista-registros');
  const turno = ++state.registrosEpoch;
  const sesion = state.sessionEpoch;
  if (!state.usuarioActual) {
    lista.textContent = 'Inicia sesión desde Mi cuenta para consultar tus solicitudes.';
    return;
  }
  // No dejamos en pantalla datos de otra sesión mientras llega la respuesta.
  lista.textContent = 'Cargando tus solicitudes…';
  try {
    const { solicitudes } = await api('/api/solicitudes');
    if (turno !== state.registrosEpoch || sesion !== state.sessionEpoch) return;
    lista.replaceChildren();
    const filtro = $('filtro-estado-solicitudes').value;
    const solicitudesFiltradas = filtro === 'todas'
      ? solicitudes
      : solicitudes.filter((solicitud) => solicitud.estado === filtro);
    $('resumen-filtro-solicitudes').textContent =
      `Mostrando ${solicitudesFiltradas.length} de ${solicitudes.length} solicitud(es)`;
    if (!solicitudes.length) {
      lista.textContent = 'No tienes solicitudes registradas todavía.';
      return;
    }
    if (!solicitudesFiltradas.length) {
      lista.textContent = 'No tienes solicitudes con este estado.';
      return;
    }
    for (const solicitud of solicitudesFiltradas) {
      const tarjeta = document.createElement('article');
      tarjeta.className = 'tarjeta-registro';
      const titulo = document.createElement('h2');
      titulo.textContent = `Solicitud #${solicitud.id_solicitud} · ${solicitud.categoria}`;
      const meta = document.createElement('p');
      meta.className = 'registro-meta';
      const persona = state.usuarioActual.tipo_usuario === 'cliente'
        ? `Profesional: ${solicitud.profesional}`
        : `Cliente: ${solicitud.cliente}`;
      const fecha = solicitud.fecha_solicitud ? new Date(solicitud.fecha_solicitud) : null;
      const fechaTexto = fecha && !Number.isNaN(fecha.getTime()) ? fecha.toLocaleString('es-CL') : 'Sin fecha';
      meta.textContent = `${persona} · ${fechaTexto}`;
      meta.classList.add('ph-persona');
      meta.prepend(avatar(state.usuarioActual.tipo_usuario==='cliente'?solicitud.profesional:solicitud.cliente,
        'registro/'+solicitud.id_solicitud+'?sesion='+state.sessionEpoch));
      const direccion = document.createElement('p');
      direccion.className = 'registro-meta';
      direccion.textContent = solicitud.direccion
        ? `Dirección del trabajo: ${solicitud.direccion}`
        : 'Dirección del trabajo: no registrada';
      const descripcion = document.createElement('p');
      descripcion.className = 'registro-descripcion';
      descripcion.textContent = solicitud.descripcion;
      const estado = document.createElement('span');
      // Los colores dependen del estado, usando solo los valores permitidos por MySQL.
      const estadosPermitidos = ['pendiente', 'aceptada', 'rechazada', 'finalizada'];
      const codigoEstado = String(solicitud.estado || '').toLowerCase();
      estado.className = `registro-estado ${estadosPermitidos.includes(codigoEstado) ? `estado-${codigoEstado}` : ''}`;
      estado.textContent = `Estado: ${solicitud.estado}`;
      tarjeta.append(titulo, meta, direccion, descripcion, estado);
      if (solicitud.ph_aceptacion)
        tarjeta.append(elemento('p','Mensaje al aceptar · '+solicitud.ph_aceptacion));
      if (solicitud.estado==='finalizada') evaluar(tarjeta,solicitud);
      if(solicitud.estado==='aceptada'||solicitud.ph_cotizacion)
        presupuestos(tarjeta,solicitud);
      let comentario;
      if (state.usuarioActual.tipo_usuario === 'profesional') {
        const acciones = [];
        if (solicitud.estado === 'pendiente') {
          comentario=campo(tarjeta,'Mensaje para el cliente al aceptar (opcional, hasta 600 caracteres)');
          acciones.push(['aceptada', 'Aceptar solicitud'], ['rechazada', 'Rechazar solicitud']);
        } else if (solicitud.estado === 'aceptada') {
          acciones.push(['finalizada', 'Marcar como finalizada']);
        }
        if (acciones.length) {
          const fila = document.createElement('div');
          fila.className = 'registro-acciones';
          const botones = [];
          for (const [valor, etiqueta] of acciones) {
            const boton = document.createElement('button');
            boton.type = 'button';
            boton.className = valor === 'rechazada' ? 'boton secundario' : 'boton';
            boton.textContent = etiqueta;
            botones.push(boton);
            boton.addEventListener('click', () => actualizarEstadoSolicitud(solicitud.id_solicitud, valor, botones, valor==='aceptada'?comentario.value:undefined));
            fila.append(boton);
          }
          tarjeta.append(fila);
        }
      }
      if (solicitud.fotos?.length) {
        const fotos = document.createElement('div');
        fotos.className = 'registro-fotos';
        for (const [index, foto] of solicitud.fotos.entries()) {
          const enlace = document.createElement('a');
          enlace.href = foto.url;
          enlace.target = '_blank';
          enlace.rel = 'noopener noreferrer';
          const imagen = document.createElement('img');
          imagen.src = foto.url;
          imagen.alt = `Foto ${index + 1} de la solicitud ${solicitud.id_solicitud}`;
          imagen.loading = 'lazy';
          enlace.append(imagen);
          fotos.append(enlace);
        }
        tarjeta.append(fotos);
      }
      lista.append(tarjeta);
    }
  } catch (error) {
    if (turno !== state.registrosEpoch || sesion !== state.sessionEpoch) return;
    lista.textContent = `No se pudieron cargar las solicitudes: ${error.message}`;
  }
}



function resenaGuardada(texto){const p=elemento('p',texto);p.className='ph-opinion';return p;}
