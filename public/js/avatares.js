import { state, registrarReinicioSesion } from './state.js';
import { $, api } from './core.js';

const ruta='/api/solicitudes/avatar/';
const css=document.createElement('link');
css.rel='stylesheet';
css.href='/ph/perfiles.css';
document.head.append(css);

function nodo(tipo,texto='') {
  const n=document.createElement(tipo);
  n.textContent=texto;
  return n;
}

export function avatar(nombre, recurso, grande=false) {
  const letras=(nombre||'?').trim().split(/\s+/).slice(0,2).map(p=>Array.from(p)[0]).join('').toUpperCase();
  const marco=nodo('span',letras);
  marco.className='ph-avatar'+(grande?' ph-grande':'');
  marco.setAttribute('aria-hidden','true');
  const img=nodo('img');
  img.alt='';
  img.loading='lazy';
  img.onerror=()=>img.remove();
  img.onload=()=>img.style.opacity='1';
  img.src=ruta+recurso;
  marco.append(img);
  return marco;
}

registrarReinicioSesion(()=>{
  $('ph-foto')?.remove();
  $('ph-retrato')?.remove();
  const usuario=state.usuarioActual;
  if(!usuario)return;
  const bloque=nodo('section');
  bloque.id='ph-foto';
  const actual=nodo('div');
  const lectura=nodo('div');
  lectura.id='ph-retrato';
  const renovar=()=>{
    const url='mio?v='+Date.now();
    for(const zona of [actual,lectura]) zona.replaceChildren(avatar(usuario.nombre,url,true));
  };
  renovar();
  const controles=nodo('div');
  const aviso=nodo('p');
  aviso.setAttribute('role','status');
  const input=nodo('input');
  input.type='file';
  input.accept='image/jpeg,image/png,image/webp';
  input.hidden=true;
  const subir=nodo('button','Subir o cambiar foto');
  const quitar=nodo('button','Quitar foto');
  subir.type=quitar.type='button';
  subir.className='boton';
  quitar.className='boton secundario';
  subir.onclick=()=>input.click();
  async function guardar(foto) {
    if(!bloque.isConnected || subir.disabled)return;
    subir.disabled=quitar.disabled=true;
    aviso.textContent='Guardando…';
    try {
      const datos=new FormData();
      if(foto){
        if(foto.size>3*1024*1024)throw new Error('La foto supera los 3 MB.');
        datos.append('fotos',foto);
      } else datos.set('quitar','si');
      await api(ruta+'mio',{method:'POST',body:datos});
      if(!bloque.isConnected)return;
      renovar();
      aviso.textContent=foto?'Foto actualizada.':'Foto eliminada.';
    } catch(e){aviso.textContent=e.message;}
    finally{input.value='';subir.disabled=quitar.disabled=false;}
  }
  input.onchange=()=>{if(input.files[0])guardar(input.files[0]);};
  quitar.onclick=()=>{if(confirm('¿Quitar tu foto de perfil?'))guardar(null);};
  const privacidad=usuario.tipo_usuario==='profesional'?'Tu foto será pública.':
    'Pueden verla los profesionales a quienes envíes o hayas enviado solicitudes.';
  controles.append(nodo('strong','Foto de perfil'),nodo('p',privacidad+' JPG, PNG o WebP hasta 3 MB y 16 megapíxeles. Los cambios de foto se guardan al instante.'),input,subir,quitar,aviso);
  bloque.append(actual,controles);
  $('perfil-lectura').prepend(lectura);
  $('form-editar-perfil').prepend(bloque);
});
