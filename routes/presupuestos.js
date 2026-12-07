'use strict';
const {randomUUID}=require('crypto');
function exigir(ok,mensaje,status=400){
  if(!ok)throw Object.assign(new Error(mensaje),{presupuesto:status});
}
function texto(valor,max){
  exigir(typeof valor==='string' && valor.length<=max,'Revisa los campos de texto.');
  return valor.trim();
}

module.exports=function instalar(router,pool,auth,upload,formatos){
  const ruta='/:id/presupuestos';
  const ejecutar=fn=>async(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    try {await fn(req,res);}
    catch(e){if(e.presupuesto)res.status(e.presupuesto).json({error:e.message});else next(e);}
  };
  function propietario(req){
    exigir(['cliente','profesional'].includes(req.user.rol),'Perfil no permitido.',403);
    return req.user.rol==='cliente'?'s.id_cliente':'p.id_usuario';
  }
  const joins=` JOIN servicios_profesionales sp ON sp.id_servicio_profesional=s.id_servicio_profesional
    JOIN perfiles_profesionales p ON p.id_profesional=sp.id_profesional `;
  async function leer(req){
    const id=Number(req.params.id);
    exigir(Number.isSafeInteger(id)&&id>0,'Solicitud inválida.');
    const [[s]]=await pool.execute('SELECT s.estado,s.ph_historial,s.ph_revision FROM solicitudes s'+joins+
      ' WHERE s.id_solicitud=? AND '+propietario(req)+'=?',[id,req.user.id]);
    exigir(s,'Solicitud no encontrada.',404);
    return {estado:s.estado,revision:s.ph_revision,versiones:JSON.parse(s.ph_historial||'[]')};
  }
  const conflicto='La solicitud o el presupuesto cambió. Vuelve a abrir Mis solicitudes.';
  async function guardar(req,h,imagenes=[]){
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      const [r]=await conn.execute('UPDATE solicitudes s'+joins+
        ` SET s.ph_revision=s.ph_revision+1,s.ph_cotizacion=?,s.ph_historial=?
          WHERE s.id_solicitud=? AND s.estado='aceptada' AND s.ph_revision=? AND `+propietario(req)+'=?',
        [h.versiones.at(-1).estado,JSON.stringify(h.versiones),Number(req.params.id),h.revision,req.user.id]);
      exigir(r.affectedRows===1,conflicto,409);
      for(const [id,buf] of imagenes)
        await conn.execute('INSERT INTO ph_imagen_presupuesto (id,imagen) VALUES (?,?)',[id,buf]);
      await conn.commit();
      h.revision++;
    }catch(e){await conn.rollback();throw e;}
    finally{conn.release();}
  }
  router.get(ruta,auth,ejecutar(async(req,res)=>res.json(await leer(req))));
  router.get(ruta+'/imagen/:foto',auth,ejecutar(async(req,res)=>{
    const h=await leer(req);
    exigir(h.versiones.some(v=>v.fotos.includes(req.params.foto)),'Imagen no encontrada.',404);
    const [[f]]=await pool.execute('SELECT imagen FROM ph_imagen_presupuesto WHERE id=?',[req.params.foto]);
    exigir(f,'Imagen no encontrada.',404);
    res.set('X-Content-Type-Options','nosniff');
    res.type('image/webp').send(f.imagen);
  }));
  router.post(ruta,auth,upload.array('fotos',3),ejecutar(async(req,res)=>{
    exigir(req.user.rol==='profesional','Solo el profesional puede cotizar.',403);
    const h=await leer(req);
    let d;
    try{d=JSON.parse(req.body.datos);}catch{exigir(false,'Datos inválidos.');}
    exigir(h.estado==='aceptada'&&d?.revision===h.revision,conflicto,409);
    const previa=h.versiones.at(-1);
    const forma=texto(d.forma,160);
    exigir(forma && Array.isArray(d.pagos)&&d.pagos.length>=1&&d.pagos.length<=20,'Indica la forma de pago y entre 1 y 20 pagos.');
    const pagos=d.pagos.map(p=>{
      const concepto=texto(p?.concepto,120);
      exigir(concepto&&Number.isSafeInteger(p.monto)&&p.monto>0&&p.monto<=999999999,'Revisa la descripción y el monto entero de cada pago.');
      return {concepto,monto:p.monto};
    });
    const fotos=d.fotos;
    const archivos=req.files||[];
    exigir(Array.isArray(fotos)&&fotos.length+archivos.length<=3&&new Set(fotos).size===fotos.length
      &&fotos.every(id=>previa?.fotos.includes(id)),'Elige hasta tres imágenes de este presupuesto.');
    const v={numero:h.versiones.length+1,estado:'pendiente',fecha:new Date().toISOString(),
      forma,pagos,total:pagos.reduce((a,p)=>a+p.monto,0),fotos,
      descripcion:texto(d.descripcion,1500),materiales:texto(d.materiales,1500)};
    const imagenes=[];
    for(const f of archivos){
      exigir(formatos[f.mimetype]?.valido(f.buffer),'Imagen inválida.');
      let buf;
      try{
        buf=await require('sharp')(f.buffer,{limitInputPixels:16000000,failOn:'warning'}).rotate()
          .resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();
      }catch{exigir(false,'No se pudo procesar la imagen. Máximo 16 megapíxeles.');}
      const id=randomUUID();
      imagenes.push([id,buf]);fotos.push(id);
    }
    if(previa?.estado==='pendiente')previa.estado='reemplazado';
    h.versiones.push(v);
    await guardar(req,h,imagenes);
    res.status(201).json(h);
  }));
  router.patch(ruta,auth,ejecutar(async(req,res)=>{
    const {revision,decision}=req.body||{};
    exigir(req.user.rol==='cliente'?['aprobado','rechazado'].includes(decision):
      req.user.rol==='profesional'&&decision==='retirado','Acción no permitida.',403);
    const h=await leer(req),v=h.versiones.at(-1);
    exigir(h.estado==='aceptada'&&revision===h.revision&&v?.estado==='pendiente',conflicto,409);
    v.estado=decision;v.respuesta=new Date().toISOString();
    await guardar(req,h);
    res.json(h);
  }));
};
