import { avatar } from './avatares.js';
function retrato(pro, grande=false) {
  return avatar(pro.profesional,'servicio/'+pro.id_servicio_profesional,grande);
}
import { cambiarVista } from './navegacion.js';
function elemento(tipo, texto='') {
  const nodo = document.createElement(tipo);
  nodo.textContent = texto;
  nodo.style.overflowWrap = 'anywhere';
  return nodo;
}

let claveEnvio;
function confirmar(respuesta, servicio, datos) {
  const cuadro = elemento('dialog');
  cuadro.style.cssText='margin:auto;width:min(92vw,480px);max-height:85vh;overflow:auto;padding:24px;border:2px solid #137661;border-radius:18px;color:#183549';
  cuadro.setAttribute('aria-label','Solicitud enviada');
  const titulo=elemento('h2','✓ Solicitud enviada');
  titulo.style.color='#137661';
  const cerrar=elemento('button','Ver mis solicitudes');
  cerrar.onclick=()=>cuadro.close();
  cuadro.append(titulo,elemento('p',`N.º ${respuesta.id_solicitud} · ${respuesta.estado}`),
    elemento('strong',servicio.categoria+' · '+servicio.profesional),
    elemento('p',datos.get('direccion')),elemento('p',datos.get('descripcion')),
    elemento('p','Fotos adjuntas: '+respuesta.fotos),cerrar);
  cuadro.onclose=()=>cuadro.remove();
  document.body.append(cuadro);
  cuadro.showModal();
  cuadro.scrollTop=0;
}
function accion(texto, hacer) {
  const b = elemento('button', texto);
  b.type = 'button';
  b.className = 'boton';
  b.addEventListener('click', hacer);
  return b;
}

// Las estrellas son decorativas. La nota en texto también se lee sin los íconos.
function estrellas(nota, cantidad=5) {
  const grupo=elemento('span');
  grupo.className='ph-estrellas';
  grupo.setAttribute('aria-hidden','true');
  const ns='http://www.w3.org/2000/svg';
  for(let i=0;i<cantidad;i++) {
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width','21');
    svg.setAttribute('height','21');
    const figura=document.createElementNS(ns,'path');
    figura.setAttribute('d','M12 2.8 L14.85 8.62 21.3 9.55 16.65 14.1 17.75 20.5 12 17.48 6.25 20.5 7.35 14.1 2.7 9.55 9.15 8.62 Z');
    figura.setAttribute('stroke-linejoin','round');
    figura.setAttribute('stroke-width','1.6');
    figura.setAttribute('fill',i<nota?'#FFC844':'#F3F6F8');
    figura.setAttribute('stroke',i<nota?'#B87509':'#8395A1');
    svg.append(figura);
    grupo.append(svg);
  }
  return grupo;
}

function pintarResenas(destino, r) {
  destino.classList.add('ph-opiniones');
  destino.replaceChildren();
  const total = Number(r.total);
  if (!total) {
    destino.append(elemento('p','Este profesional aún no tiene reseñas.'));
    return;
  }
  const promedio = Number(r.promedio).toLocaleString('es-CL',{minimumFractionDigits:1});
  const resumen=elemento('strong',`${promedio} de 5 · ${total} ${total===1?'reseña':'reseñas'}`);
  resumen.prepend(estrellas(1,1));
  destino.append(resumen);
  const inicio = (r.pagina-1)*10+1;
  destino.append(elemento('p',`Mostrando ${inicio}–${inicio+r.opiniones.length-1} de ${total}`));
  for (const o of r.opiniones) {
    const bloque = elemento('article');
    bloque.className='ph-opinion';
    const nota=elemento('strong',o.nota+'/5');
    nota.prepend(estrellas(Number(o.nota)));
    const texto = elemento('p',o.texto || 'Sin comentario.');
    texto.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 0';
    bloque.append(nota,elemento('span',' · '+o.categoria),texto);
    destino.append(bloque);
  }
}

async function leerResenas(pro,pagina) {
  const r = await api('/api/solicitudes/resenas/'+pro.id_servicio_profesional+'?pagina='+pagina);
  if (!Number.isInteger(r.pagina)) throw new Error('Actualiza el servidor de ProHogar y vuelve a intentar.');
  return r;
}

function abrirPerfil(pro,origen) {
  const y = window.scrollY;
  document.getElementById('ph-perfil-publico')?.remove();
  const vista = elemento('section');
  vista.id='ph-perfil-publico';
  vista.dataset.vistaPagina=vista.id;
  vista.className='vista';
  const caja=elemento('div');
  caja.style.cssText='max-width:1080px;margin:auto;padding:clamp(14px,4vw,32px);background:white;color:#183549;border:1px solid #cad8da;border-radius:18px';
  const volver=()=>{
    cambiarVista('servicios');
    origen.focus({preventScroll:true});
    window.scrollTo(0,y);
  };
  const nombre=elemento('h1',pro.profesional);
  nombre.tabIndex=-1;
  const portada=elemento('div');
  portada.className='ph-portada';
  const identidad=elemento('div');
  identidad.append(elemento('small','PERFIL PROFESIONAL'),nombre);
  portada.append(retrato(pro,true),identidad);
  caja.append(accion('← Volver a profesionales',volver),portada);
  const areas=elemento('div');
  areas.setAttribute('aria-live','polite');
  caja.append(areas);
  async function cargarPerfil() {
    areas.textContent='Cargando perfil…';
    try {
      const perfil=await api('/api/solicitudes/perfil-publico/'+encodeURIComponent(pro.id_servicio_profesional));
      if (!vista.isConnected) return;
      nombre.textContent=perfil.profesional;
      const presentacion=elemento('p',perfil.descripcion_profesional || 'Sin presentación.');
      presentacion.style.whiteSpace='pre-wrap';
      areas.replaceChildren(estadoAgenda(perfil.disponibilidad),presentacion,elemento('h2','Servicios que ofrece'));
      const grid=elemento('div');
      grid.className='ph-grid';
      areas.append(grid);
      for (const servicio of perfil.servicios) {
        const ficha=elemento('article');
        ficha.className='ph-servicio';
        ficha.append(elemento('h3',servicio.categoria));
        if(servicio.descripcion_servicio && servicio.descripcion_servicio!==perfil.descripcion_profesional)
          ficha.append(elemento('p',servicio.descripcion_servicio));
        const solicitar=accion('Solicitar trabajo',()=>{
          volver();
          elegirProfesional({...servicio,disponibilidad:perfil.disponibilidad,profesional:perfil.profesional});
        });
        solicitar.setAttribute('aria-label','Solicitar trabajo de '+servicio.categoria);
        ficha.append(solicitar);
        grid.append(ficha);
      }
      caja.append(titulo,listado);
      cargar(1,false);
    } catch(e) {
      areas.replaceChildren(elemento('p',e.message),accion('Reintentar',cargarPerfil));
    }
  }
  const titulo=elemento('h2','Reseñas de todos sus servicios');
  titulo.className='ph-titulo-resenas';
  titulo.tabIndex=-1;
  const listado=elemento('div');
  listado.setAttribute('aria-live','polite');

  vista.append(caja);
  $('servicios').after(vista);
  cambiarVista(vista.id);
  nombre.focus({preventScroll:true});

  async function cargar(pagina,mover=true) {
    if(mover) {
      titulo.focus();
      titulo.scrollIntoView({block:'center'});
    }
    listado.textContent='Cargando reseñas…';
    try {
      const r=await leerResenas(pro,pagina);
      pintarResenas(listado,r);
      if(r.paginas<=1) return;
      const fila=elemento('nav');
      fila.setAttribute('aria-label','Páginas de reseñas');
      fila.style.cssText='display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:12px;margin-top:18px';
      if(r.pagina>1) fila.append(accion('Anterior',()=>cargar(r.pagina-1)));
      fila.append(elemento('span',`Página ${r.pagina} de ${r.paginas}`));
      if(r.pagina<r.paginas) fila.append(accion('Siguiente',()=>cargar(r.pagina+1)));
      listado.append(fila);
    } catch(e) {
      listado.replaceChildren(elemento('p',e.message),accion('Reintentar',()=>cargar(pagina)));
    }
  }
  cargarPerfil();
}

function opiniones(pro) {
  const panel=elemento('details');
  const contenido=elemento('div');
  const todas=accion('Ver todas',()=>abrirPerfil(pro,todas));
  todas.setAttribute('aria-label','Ver todas las reseñas de '+pro.profesional);
  panel.append(elemento('summary','Ver reseñas'),contenido,todas);
  let turno=0;
  panel.ontoggle=async()=>{
    const actual=++turno;
    if (!panel.open) return;
    contenido.textContent='Cargando…';
    try {
      const r=await leerResenas(pro,1);
      if(actual===turno) pintarResenas(contenido,r);
    } catch(e) { if(actual===turno) contenido.textContent=e.message; }
  };
  return panel;
}

import { state, registrarReinicioSesion } from './state.js';
import { $, api, mensaje } from './core.js';
import { abrirAcceso, crearListaAreas } from './cuenta.js';


export function limpiarSeleccionSolicitud() {
  state.categoriaElegida = null;
  state.servicioElegido = null;
  $('panel-solicitud').hidden = true;
  $('panel-profesionales').hidden = false;
  $('form-solicitud').reset();
  $('detalle-seleccion').textContent = '';
  $('resultado-solicitud').hidden = true;
  $('resultado-solicitud').textContent = '';
  $('ayuda-fotos').textContent = 'Puedes adjuntar hasta 3 fotos JPG, PNG o WebP (máximo 3 MB por foto).';
  for (const boton of $('categorias').querySelectorAll('button')) {
    boton.classList.remove('categoria-activa');
    boton.setAttribute('aria-pressed', 'false');
  }
}

const base='/api/solicitudes/';
const fechaLocal=f=>f.split('-').reverse().join('/');
function estadoAgenda(d) {
  if(!d)throw new Error('Reinicia el servidor para actualizar la disponibilidad.');
  const caja=elemento('span');
  caja.className='ph-agenda';
  const sello=elemento('strong',d.ocupado?'Ocupado hasta '+fechaLocal(d.hasta):'Disponible');
  sello.className=d.ocupado?'ph-ocupado':'ph-libre';
  caja.append(sello);
  if(d.desde&&!d.ocupado)caja.append(elemento('small','Ocupado del '+fechaLocal(d.desde)+' al '+fechaLocal(d.hasta)));
  return caja;
}
function campo(destino,titulo,control){
  const label=elemento('label',titulo);
  label.append(control);
  destino.append(label);
  return control;
}
function opciones(destino,titulo,pares){
  const select=campo(destino,titulo,elemento('select'));
  for(const [valor,texto] of pares)select.add(new Option(texto,valor));
  return select;
}

const filtros=$('categorias');
filtros.replaceChildren();
filtros.className='ph-filtros';
filtros.previousElementSibling.textContent='Filtrar profesionales';
$('servicios').querySelector('.encabezado-vista p:last-child').textContent='Compara especialidades, reseñas y disponibilidad.';
const tipo=opciones(filtros,'Tipo de trabajo',[['','Todos los trabajos']]);
const minimo=opciones(filtros,'Calificación mínima',[['','Todas, incluso sin reseñas'],...[1,2,3,4,4.5,5].map(n=>[n,n.toLocaleString('es-CL')+' ★ o más'])]);
const condicion=opciones(filtros,'Disponibilidad hoy',[['','Todos'],['libre','Disponibles'],['ocupado','Ocupados']]);
const lista=$('lista-profesionales');
const mas=accion('Mostrar más',()=>{limite+=12; pintar(true);});
mas.hidden=true;
lista.after(mas);
let directorio=null, limite=12, version=0, actualizado=0;
const coincide=s=>!tipo.value||String(s.id_categoria_servicio)===tipo.value;
function filtrar(p){
  return p.servicios.some(coincide) &&
    (!minimo.value||(p.total>0&&p.promedio>=Number(minimo.value))) &&
    (!condicion.value||p.disponibilidad.ocupado===(condicion.value==='ocupado'));
}
function pintar(anexar=false){
  if(!directorio)return;
  const resultados=directorio.filter(filtrar);
  $('titulo-profesionales').textContent='Profesionales ('+resultados.length+')';
  if(!anexar)lista.replaceChildren();
  mas.hidden=resultados.length<=limite;
  if(!resultados.length)lista.textContent='No hay profesionales que coincidan con estos filtros.';
  for(const p of resultados.slice(anexar?limite-12:0,limite)){
    const trabajos=p.servicios.filter(coincide);
    const pro={...p,...trabajos[0]};
    const tarjeta=elemento('article');
    tarjeta.className='tarjeta-profesional ph-ficha';
    const nombre=elemento('h3',p.profesional);
    nombre.className='ph-persona';
    nombre.prepend(retrato(pro));
    const nota=elemento('span',p.total?
      p.promedio.toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})+' / 5 · '+p.total+(p.total===1?' reseña':' reseñas'):'Sin reseñas');
    if(p.total)nota.prepend(estrellas(1,1));
    tarjeta.append(nombre,estadoAgenda(p.disponibilidad),nota,
      elemento('p',p.servicios.map(s=>s.categoria).join(' · ')));
    let elegir;
    if(trabajos.length>1)elegir=opciones(tarjeta,'Trabajo a solicitar',[['','Elige una especialidad'],...trabajos.map((s,i)=>[i,s.categoria])]);
    const fila=elemento('div');
    fila.className='ph-acciones';
    const perfil=accion('Ver perfil',()=>abrirPerfil(pro,perfil));
    perfil.classList.add('secundario');
    fila.append(perfil,accion('Solicitar trabajo',()=>{
      if(elegir&&!elegir.value){
        elegir.required=true;
        elegir.reportValidity();
        return;
      }
      elegirProfesional({...p,...trabajos[elegir?Number(elegir.value):0]});
    }));
    tarjeta.append(fila,opiniones(pro));
    lista.append(tarjeta);
  }
}
const controlesFiltro=[tipo,minimo,condicion];
let anteriores=controlesFiltro.map(c=>c.value);
function aplicar(){
  if (!$('panel-solicitud').hidden) {
    const form=$('form-solicitud');
    const enviando=form.querySelector('[type="submit"]').disabled;
    const datos=form.elements.direccion.value || form.elements.descripcion.value || $('fotos-solicitud').files.length;
    if(enviando || (datos && !window.confirm('Estás saliendo de la solicitud sin enviarla. Se perderán los datos y las fotos que agregaste. ¿Quieres salir?'))){
      controlesFiltro.forEach((c,i)=>{c.value=anteriores[i];});
      if(enviando) mensaje('Espera a que termine el envío antes de cambiar los filtros.');
      return;
    }
    limpiarSeleccionSolicitud();
    $('id-servicio-seleccionado').value='';
    $('ph-estado-envio')?.remove();
    claveEnvio=null;
  }
  anteriores=controlesFiltro.map(c=>c.value);
  limite=12;
  pintar();
}
filtros.onchange=aplicar;
filtros.append(accion('Limpiar filtros',()=>{tipo.value=minimo.value=condicion.value='';aplicar();}));
async function actualizar(){
  const turno=++version;
  $('panel-profesionales').hidden=false;
  if(!directorio){
    $('titulo-profesionales').textContent='Profesionales';
    lista.textContent='Buscando profesionales…';
  }
  try{
    const {profesionales}=await api(base+'directorio');
    if(turno!==version)return;
    actualizado=Date.now();
    if(JSON.stringify(profesionales)===JSON.stringify(directorio))return;
    directorio=profesionales;
    pintar();
  }catch(e){
    if(turno!==version)return;
    directorio=null;mas.hidden=true;
    lista.replaceChildren(elemento('p',e.message),accion('Reintentar',actualizar));
  }
}
new MutationObserver(()=>{if(!$('servicios').hidden)actualizar();})
  .observe($('servicios'),{attributes:true,attributeFilter:['hidden']});
window.addEventListener('focus',()=>{
  if(!$('servicios').hidden&&Date.now()-actualizado>60000)actualizar();
});

registrarReinicioSesion(()=>{
  $('ph-mi-agenda')?.remove();
  if(state.usuarioActual?.tipo_usuario!=='profesional')return;
  const caja=elemento('section');
  caja.id='ph-mi-agenda';
  $('perfil-lectura').append(caja);
  async function cargar(){
    try{
      const d=await api(base+'disponibilidad');
      if(!caja.isConnected)return;
      const panel=elemento('details');
      panel.append(elemento('summary','Cambiar disponibilidad'));
      const form=elemento('form');
      const modo=opciones(form,'Estado',[['libre','Disponible · sin período ocupado'],['ocupado','Ocupado durante un período']]);
      modo.value=d.desde?'ocupado':'libre';
      const fechas=elemento('div');
      fechas.className='ph-fechas';
      const desde=campo(fechas,'Desde',elemento('input'));
      const hasta=campo(fechas,'Hasta (inclusive)',elemento('input'));
      desde.type=hasta.type='date';
      desde.required=hasta.required=true;
      desde.value=d.desde||d.hoy;
      hasta.value=d.hasta||d.hoy;
      desde.onchange=()=>{hasta.min=desde.value>d.hoy?desde.value:d.hoy;};
      desde.onchange();
      modo.onchange=()=>{fechas.hidden=desde.disabled=hasta.disabled=modo.value==='libre';};
      modo.onchange();
      const guardar=elemento('button','Guardar disponibilidad');
      guardar.className='boton';
      const aviso=elemento('p');
      aviso.setAttribute('role','status');
      form.append(fechas,elemento('p','El período es público y se aplica a todos tus servicios. Puedes seguir recibiendo solicitudes.'),guardar,aviso);
      form.onsubmit=async e=>{
        e.preventDefault();
        if(guardar.disabled||!caja.isConnected)return;
        guardar.disabled=true;
        try{
          await api(base+'disponibilidad',{method:'PATCH',body:JSON.stringify({
            desde:desde.disabled?null:desde.value,hasta:hasta.disabled?null:hasta.value
          })});
          if(!caja.isConnected)return;
          mensaje('Disponibilidad guardada.');
          await cargar();
        }catch(error){aviso.textContent=error.message;guardar.disabled=false;}
      };
      panel.append(form);
      caja.replaceChildren(elemento('h2','Mi disponibilidad'),estadoAgenda(d),panel);
    }catch(e){caja.replaceChildren(elemento('p',e.message),accion('Reintentar',cargar));}
  }
  cargar();
});

function elegirProfesional(profesional) {
  if (!state.usuarioActual) {
    abrirAcceso('ingresar');
    mensaje('Inicia sesión como cliente para solicitar un trabajo.');
    return;
  }
  if (state.usuarioActual.tipo_usuario !== 'cliente') {
    mensaje('Solo los clientes pueden solicitar trabajos. Para ofrecer servicios, usa tu perfil profesional.', true);
    return;
  }
  state.servicioElegido = profesional;
  $('id-servicio-seleccionado').value = profesional.id_servicio_profesional;
  $('detalle-seleccion').textContent = `${profesional.categoria} · ${profesional.profesional}`;
  $('detalle-seleccion').classList.add('ph-persona');
  $('detalle-seleccion').prepend(retrato(profesional));
  $('ph-estado-envio')?.remove();
  const agenda=estadoAgenda(profesional.disponibilidad);
  agenda.id='ph-estado-envio';
  $('detalle-seleccion').after(agenda);
  $('form-solicitud').elements.descripcion.value = '';
  $('form-solicitud').elements.direccion.value = '';
  $('fotos-solicitud').value = '';
  $('ayuda-fotos').textContent = 'Puedes adjuntar hasta 3 fotos JPG, PNG o WebP (máximo 3 MB por foto).';
  $('resultado-solicitud').hidden = true;
  $('panel-solicitud').hidden = false;
  $('panel-solicitud').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('btn-cancelar-solicitud').addEventListener('click', () => {
  state.servicioElegido = null;
  $('panel-solicitud').hidden = true;
  $('resultado-solicitud').hidden = true;
});

$('fotos-solicitud').addEventListener('change', (evento) => {
  const archivos = Array.from(evento.currentTarget.files || []);
  const valido = archivos.length <= 3 && archivos.every((f) =>
    f.size <= 3 * 1024 * 1024 && ['image/jpeg','image/png','image/webp'].includes(f.type));
  if (!valido) {
    evento.currentTarget.value = '';
    $('ayuda-fotos').textContent = 'Máximo 3 fotos JPG, PNG o WebP, de hasta 3 MB cada una.';
    mensaje('Revisa la cantidad, tamaño y formato de las fotos.', true);
  } else {
    $('ayuda-fotos').textContent = archivos.length
      ? `${archivos.length} foto(s) seleccionada(s).` : 'Puedes adjuntar hasta 3 fotos.';
  }
});

$('form-solicitud').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!state.servicioElegido || !state.usuarioActual || state.usuarioActual.tipo_usuario !== 'cliente') return;
  const formulario = evento.currentTarget;
  const boton = formulario.querySelector('[type="submit"]');
  if (boton.disabled) return;
  const servicio = state.servicioElegido;
  const usuarioEnEnvio = state.usuarioActual.id_usuario;
  const sesionEnEnvio = state.sessionEpoch;
  boton.disabled = true;
  const resultado = $('resultado-solicitud');
  resultado.hidden = true;
  try {
    const datos = new FormData();
    claveEnvio ||= crypto.randomUUID();
    datos.set('clave',claveEnvio);
    datos.set('id_servicio_profesional', String(state.servicioElegido.id_servicio_profesional));
    datos.set('descripcion', formulario.elements.descripcion.value.trim());
    datos.set('direccion', formulario.elements.direccion.value.trim());
    const archivos = Array.from($('fotos-solicitud').files || []);
    if (archivos.length > 3 || archivos.some(f => f.size > 3 * 1024 * 1024)) {
      throw new Error('Puedes adjuntar un máximo de 3 fotos de hasta 3 MB cada una.');
    }
    for (const archivo of archivos) datos.append('fotos', archivo, archivo.name);
    const actual=await api(base+'perfil-publico/'+servicio.id_servicio_profesional);
    if(sesionEnEnvio!==state.sessionEpoch || state.servicioElegido!==servicio)return;
    const d=actual.disponibilidad;
    const agenda=estadoAgenda(d);
    agenda.id='ph-estado-envio';
    $('ph-estado-envio')?.replaceWith(agenda);
    if(d.desde && !window.confirm((d.ocupado?'Ocupado hasta '+fechaLocal(d.hasta):
      'Ocupado del '+fechaLocal(d.desde)+' al '+fechaLocal(d.hasta))+
      '. ¿Quieres enviar la solicitud y coordinar la fecha con el profesional?'))return;
    const respuesta = await api('/api/solicitudes', { method: 'POST', body: datos });
    if (sesionEnEnvio !== state.sessionEpoch || state.usuarioActual?.id_usuario !== usuarioEnEnvio) return;
    claveEnvio = null;
    limpiarSeleccionSolicitud();
    $('filtro-estado-solicitudes').value='todas';
    cambiarVista('registros');
    confirmar(respuesta, servicio, datos);
  } catch (error) {
    if (sesionEnEnvio !== state.sessionEpoch || state.usuarioActual?.id_usuario !== usuarioEnEnvio) return;
    resultado.textContent = error.message;
    resultado.className = 'resultado-solicitud error';
    resultado.hidden = false;
  } finally {
    boton.disabled = false;
  }
});

export async function cargarCategorias() {
  try {
    const { categorias } = await api('/api/catalogo/categorias');
    for(const c of categorias)tipo.add(new Option(c.nombre,c.id_categoria_servicio));
    crearListaAreas('areas-registro', categorias, 'registro');
    crearListaAreas('areas-edicion', categorias, 'edicion');
  } catch (error) {
    filtros.append(elemento('p',error.message+' Recarga la página para recuperar las categorías.'));
  }
}

registrarReinicioSesion(limpiarSeleccionSolicitud);
