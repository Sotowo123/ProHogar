import {api} from './core.js';
import {state} from './state.js';

const pesos=n=>'$'+n.toLocaleString('es-CL');
function monto(v){
  const s=v.trim();
  if(!/^(?:[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(s))return NaN;
  const n=Number(s.replaceAll('.',''));
  return n<=999999999?n:NaN;
}
function crear(tipo,texto=''){
  const el=document.createElement(tipo);
  el.textContent=texto;
  return el;
}
function boton(texto,fn,principal=false){
  const b=crear('button',texto);
  b.className='boton'+(principal?'':' secundario');
  b.type='button';
  b.onclick=fn;
  b.style.margin='5px 6px 5px 0';
  return b;
}
function campo(p,tipo,label,valor='',max=1500){
  const l=crear('label',label),input=crear(tipo);
  input.maxLength=max;
  input.value=valor;
  input.style.cssText='display:block;width:100%;min-width:0;padding:9px;border:1px solid #abc4b9;border-radius:9px;margin:4px 0 10px';
  l.style.cssText='display:block;min-width:0;font-size:14px;font-weight:650;color:#0b4d77';
  l.append(input);p.append(l);
  return input;
}
function imagen(p,url){
  const a=crear('a'),img=crear('img');
  a.href=url;a.target='_blank';a.rel='noopener';
  img.src=url;img.loading='lazy';img.alt='Abrir imagen del presupuesto';
  img.style.cssText='width:84px;height:68px;object-fit:cover;border-radius:8px;margin:4px';
  a.append(img);p.append(a);
}

function editor(p,v,url,enviar){
  const form=crear('form'),filas=crear('div'),total=crear('h3');
  form.style.cssText='padding:14px;background:#f2f8f5;border-radius:12px';
  form.append(crear('h3',v?'Nueva versión del presupuesto':'Presupuesto en pesos chilenos'));
  const descripcion=campo(form,'textarea','Descripción del presupuesto (opcional)',v?.descripcion);
  const materiales=campo(form,'textarea','Materiales necesarios (uno por línea, opcional)',v?.materiales);
  materiales.placeholder='Indica cantidades, quién los compra y si están incluidos en el total.';
  const forma=campo(form,'input','Forma de pago',v?.forma,160);
  forma.placeholder='Por ejemplo, transferencia o efectivo';forma.required=true;
  form.append(filas);
  const pagos=()=>Array.from(filas.children,r=>r.leer());
  function recalcular(){
    const suma=pagos().reduce((a,p)=>a+p.monto,0);
    total.textContent=Number.isFinite(suma)?'Total · '+pesos(suma)+' CLP':'Completa los montos para ver el total.';
    agregar.disabled=filas.children.length>=20;
  }
  function fila(pago){
    const r=crear('div');
    r.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:8px;border-top:1px solid #cdded5;padding-top:10px';
    const concepto=campo(r,'input','Descripción del pago',pago?.concepto,120);
    concepto.parentElement.style.flex='2 1 180px';
    concepto.placeholder='Ej. Anticipo para materiales';
    const valor=campo(r,'input','Monto en CLP',pago?.monto.toLocaleString('es-CL'),15);
    valor.parentElement.style.flex='1 1 115px';
    valor.inputMode='numeric';valor.placeholder='200.000';
    concepto.required=valor.required=true;
    valor.oninput=()=>{
      valor.setCustomValidity(Number.isFinite(monto(valor.value))?'':'Usa pesos enteros, por ejemplo 200000 o 200.000.');
      recalcular();
    };
    r.leer=()=>({concepto:concepto.value.trim(),monto:monto(valor.value)});
    r.append(boton('Quitar',()=>{r.remove();recalcular();}));
    filas.append(r);recalcular();
  }
  const agregar=boton('＋ Agregar pago',()=>fila());
  form.append(agregar,total);
  for(const pago of v?.pagos||[null])fila(pago);
  const previas=(v?.fotos||[]).map(id=>{
    const caja=crear('div'),l=crear('label',' Conservar en esta versión');
    const check=crear('input');check.type='checkbox';check.checked=true;check.value=id;
    imagen(caja,url+'/imagen/'+id);l.prepend(check);caja.append(l);form.append(caja);
    return check;
  });
  const fotos=campo(form,'input','Imágenes opcionales · hasta 3 en total, de 3 MB cada una');
  fotos.type='file';fotos.multiple=true;fotos.accept='image/jpeg,image/png,image/webp';
  const aviso=crear('p');aviso.setAttribute('role','status');
  const enviarBtn=crear('button','Enviar presupuesto al cliente');
  enviarBtn.className='boton';
  form.append(crear('p','El total suma todos los pagos. Cada versión contiene el presupuesto completo y requiere aprobación.'),enviarBtn,aviso);
  form.onsubmit=e=>{
    e.preventDefault();
    const conservar=previas.filter(c=>c.checked).map(c=>c.value);
    if(!pagos().length){aviso.textContent='Agrega al menos un pago.';return;}
    if(fotos.files.length+conservar.length>3||Array.from(fotos.files).some(f=>f.size>3145728)){
      aviso.textContent='Puedes incluir hasta 3 imágenes de 3 MB cada una.';return;
    }
    enviar({descripcion:descripcion.value,materiales:materiales.value,forma:forma.value,pagos:pagos(),fotos:conservar},fotos.files);
  };
  p.append(form);
}

export function presupuestos(tarjeta,s){
  const pro=state.usuarioActual.tipo_usuario==='profesional';
  const url='/api/solicitudes/'+s.id_solicitud+'/presupuestos';
  const panel=crear('details'),titulo=crear('summary'),contenido=crear('fieldset'),error=crear('p');
  contenido.style.cssText='border:0;padding:10px 0;min-width:0;overflow-wrap:anywhere';
  error.setAttribute('role','status');
  function encabezado(estado){
    titulo.textContent=estado?'Último presupuesto · '+estado:pro?'＋ Agregar presupuesto':'Consultar presupuesto';
  }
  encabezado(s.ph_cotizacion);
  panel.append(titulo,contenido,error);tarjeta.append(panel);
  async function consultar(opciones){
    if(contenido.disabled || !panel.isConnected)return;
    contenido.disabled=true;
    error.textContent='Cargando…';
    try{
      const h=await api(url,opciones);
      error.textContent='';dibujar(h);
    }catch(e){error.textContent=e.message;}
    finally{contenido.disabled=false;}
  }
  panel.ontoggle=()=>{if(panel.open&&!contenido.childElementCount)consultar();};
  function dibujar(h){
    const ultimo=h.versiones.at(-1);
    const vigente=h.versiones.filter(v=>v.estado==='aprobado').at(-1);
    encabezado(ultimo?.estado);
    contenido.replaceChildren(crear('strong',vigente?'Vigente · versión '+vigente.numero+' · '+pesos(vigente.total):'Sin presupuesto aprobado'));
    for(const v of [...h.versiones].reverse()){
      const ficha=crear('details');
      ficha.open=v===ultimo||v===vigente;
      ficha.append(crear('summary','Versión '+v.numero+' · '+v.estado+' · '+pesos(v.total)));
      const detalle=(nombre,valor)=>{
        if(!valor)return;
        const texto=crear('p',valor);texto.style.whiteSpace='pre-wrap';
        ficha.append(crear('strong',nombre),texto);
      };
      detalle('Descripción',v.descripcion);detalle('Materiales',v.materiales);detalle('Forma de pago',v.forma);
      const lista=crear('ol');
      for(const pago of v.pagos)lista.append(crear('li',pago.concepto+' · '+pesos(pago.monto)));
      ficha.append(lista,crear('h3','Total · '+pesos(v.total)+' CLP'));
      for(const id of v.fotos)imagen(ficha,url+'/imagen/'+id);
      contenido.append(ficha);
    }
    if(h.estado!=='aceptada')return;
    if(ultimo?.estado==='pendiente'){
      contenido.append(crear('p','Antes de finalizar el trabajo, el cliente debe responder o el profesional retirar la propuesta.'));
      for(const [nombre,decision] of pro?[['Retirar propuesta','retirado']]:[['Aprobar','aprobado'],['Rechazar','rechazado']]){
        contenido.append(boton(nombre,()=>{
          if(confirm(nombre+' · versión '+ultimo.numero+' por '+pesos(ultimo.total)+' CLP. ¿Confirmas?'))
            consultar({method:'PATCH',body:JSON.stringify({revision:h.revision,decision})});
        },decision==='aprobado'));
      }
    }
    if(pro){
      const abrir=()=>editor(contenido,ultimo,url,(datos,fotos)=>{
        const body=new FormData();
        body.set('datos',JSON.stringify({...datos,revision:h.revision}));
        for(const f of fotos)body.append('fotos',f);
        consultar({method:'POST',body});
      });
      if(!ultimo)abrir();
      else{
        const editar=boton('Modificar presupuesto',()=>{editar.remove();abrir();});
        contenido.append(editar);
      }
    }
  }
}
