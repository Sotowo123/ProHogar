'use strict';
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

// Guardar las imágenes fuera de /public para impedir accesos directos.
const carpetaFotos = path.join(__dirname, '..', 'uploads', 'solicitudes');
const maxBytes = 3 * 1024 * 1024;
const formatos = {
  'image/jpeg': { extension: 'jpg', valido: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff },
  'image/png': { extension: 'png', valido: (buf) => buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
  'image/webp': { extension: 'webp', valido: (buf) => buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' }
};
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 3, fileSize: maxBytes, fields: 4, fieldSize: 8 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!Object.hasOwn(formatos, file.mimetype)) return cb(new Error('Solo se permiten imágenes JPG, PNG o WebP.'));
    cb(null, true);
  }
});


// El filtro por el usuario conectado se ejecuta EN MYSQL, no solo en la interfaz.
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const rol = req.user.rol;
    if (!['cliente','profesional'].includes(rol)) return res.status(403).json({ error: 'Perfil no autorizado.' });
    const condiciones = rol === 'cliente' ? 's.id_cliente = ?' : 'p.id_usuario = ?';
    const [solicitudes] = await pool.execute(
      `SELECT s.ph_cotizacion, s.id_solicitud, s.descripcion, s.direccion, s.estado, s.fecha_solicitud,
              cat.nombre AS categoria, profesional.nombre AS profesional,
              cliente.nombre AS cliente, s.ph_aceptacion, s.ph_cliente_nota, s.ph_cliente_texto,
              s.ph_profesional_nota, s.ph_profesional_texto
       FROM solicitudes s
       JOIN usuarios cliente ON cliente.id_usuario = s.id_cliente
       JOIN servicios_profesionales sp ON sp.id_servicio_profesional = s.id_servicio_profesional
       JOIN perfiles_profesionales p ON p.id_profesional = sp.id_profesional
       JOIN usuarios profesional ON profesional.id_usuario = p.id_usuario
       JOIN categorias_servicios cat ON cat.id_categoria_servicio = sp.id_categoria_servicio
       LEFT JOIN (
         SELECT s.id_solicitud FROM solicitudes s
         JOIN servicios_profesionales sp ON sp.id_servicio_profesional=s.id_servicio_profesional
         JOIN perfiles_profesionales p ON p.id_profesional=sp.id_profesional
         WHERE ${condiciones}
         ORDER BY s.fecha_solicitud DESC,s.id_solicitud DESC LIMIT 50
       ) recientes ON recientes.id_solicitud=s.id_solicitud
       WHERE ${condiciones} AND (recientes.id_solicitud IS NOT NULL OR s.ph_cotizacion IS NOT NULL OR s.estado='aceptada')
       ORDER BY s.fecha_solicitud DESC, s.id_solicitud DESC`,
      [req.user.id,req.user.id]
    );
    if (solicitudes.length) {
      const ids = solicitudes.map((s) => s.id_solicitud);
      const [fotos] = await pool.query(
        `SELECT id_foto, id_solicitud FROM fotos_solicitudes WHERE id_solicitud IN (${ids.map(() => '?').join(',')}) ORDER BY id_foto`, ids
      );
      for (const solicitud of solicitudes) {
        solicitud.fotos = fotos.filter((f) => Number(f.id_solicitud) === Number(solicitud.id_solicitud))
          .map((f) => ({ id_foto: f.id_foto, url: `/api/solicitudes/fotos/${f.id_foto}` }));
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({ solicitudes });
  } catch (err) { next(err); }
});

// El profesional destinatario puede aceptar, rechazar o finalizar solicitudes.
// La condición sobre el estado original impide cambios contradictorios o duplicados.
router.patch('/:id/estado', requireAuth, async (req, res, next) => {
  if (req.user.rol !== 'profesional') {
    return res.status(403).json({ error: 'Solo el profesional destinatario puede cambiar el estado.' });
  }
  const id = Number(req.params.id);
  const nuevoEstado = req.body?.estado;
  const comentario = req.body?.comentario ?? '';
  if (typeof comentario !== 'string' || comentario.length > 600)
    return res.status(400).json({error:'El comentario admite hasta 600 caracteres.'});
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: 'Identificador de solicitud inválido.' });
  }
  const estadoAnterior = {
    aceptada: 'pendiente',
    rechazada: 'pendiente',
    finalizada: 'aceptada'
  }[nuevoEstado];
  if (!estadoAnterior) {
    return res.status(400).json({ error: 'Estado no permitido.' });
  }
  try {
    // El filtro por usuario se ejecuta en MySQL, no depende del frontend.
    const [resultado] = await pool.execute(
      `UPDATE solicitudes s
       JOIN servicios_profesionales sp
         ON sp.id_servicio_profesional = s.id_servicio_profesional
       JOIN perfiles_profesionales p ON p.id_profesional = sp.id_profesional
       SET s.estado = ?, s.ph_aceptacion = COALESCE(?, s.ph_aceptacion)
       WHERE s.id_solicitud = ?
         AND p.id_usuario = ?
         AND s.estado = ? AND COALESCE(s.ph_cotizacion,'') <> 'pendiente'`,
      [nuevoEstado, nuevoEstado === 'aceptada' ? comentario.trim() : null, id, req.user.id, estadoAnterior]
    );
    if (!resultado.affectedRows) {
      return res.status(409).json({
        error: 'No se pudo actualizar. Revisa el estado y que no haya un presupuesto pendiente. Actualiza la lista.'
      });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ mensaje: 'Estado actualizado correctamente.', id_solicitud: id, estado: nuevoEstado });
  } catch (err) { next(err); }
});

// Las fotos se entregan solamente a quien creó la solicitud o al profesional destinatario.
router.get('/fotos/:id', requireAuth, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Foto inválida.' });
  try {
    const [filas] = await pool.execute(
      `SELECT f.archivo, f.mime
       FROM fotos_solicitudes f
       JOIN solicitudes s ON s.id_solicitud = f.id_solicitud
       JOIN servicios_profesionales sp ON sp.id_servicio_profesional = s.id_servicio_profesional
       JOIN perfiles_profesionales p ON p.id_profesional = sp.id_profesional
       WHERE f.id_foto = ? AND (s.id_cliente = ? OR p.id_usuario = ?) LIMIT 1`,
      [id, req.user.id, req.user.id]
    );
    if (!filas.length) return res.status(404).json({ error: 'Foto no disponible.' });
    const { archivo, mime } = filas[0];
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(archivo) || !formatos[mime]) {
      return res.status(404).json({ error: 'Foto no disponible.' });
    }
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' });
    res.sendFile(path.join(carpetaFotos, archivo), (err) => {
      if (err && !res.headersSent) next(err);
    });
  } catch (err) { next(err); }
});

router.post('/', requireAuth, upload.array('fotos', 3), async (req, res, next) => {
  if (req.user.rol !== 'cliente') return res.status(403).json({ error: 'Solo los clientes pueden crear solicitudes.' });
  const servicioId = Number(req.body?.id_servicio_profesional);
  const descripcion = typeof req.body?.descripcion === 'string' ? req.body.descripcion.trim() : '';
  const direccion = typeof req.body?.direccion === 'string' ? req.body.direccion.trim() : '';
  if (!Number.isSafeInteger(servicioId) || servicioId < 1 || descripcion.length < 15 || descripcion.length > 1000) {
    return res.status(400).json({ error: 'Selecciona un profesional y escribe una descripción de 15 a 1000 caracteres.' });
  }
  if (direccion.length < 5 || direccion.length > 255) {
    return res.status(400).json({ error: 'Ingresa la dirección del trabajo (entre 5 y 255 caracteres).' });
  }
  const archivos = [];
  let conn;
  try {
    for (const file of req.files || []) {
      if (!formatos[file.mimetype]?.valido(file.buffer)) {
        return res.status(400).json({ error: 'Una foto no corresponde a un formato de imagen válido.' });
      }
    }
    const [clientes] = await pool.execute(
      `SELECT id_usuario FROM usuarios WHERE id_usuario = ? AND tipo_usuario = 'cliente' LIMIT 1`,
      [req.user.id]
    );
    if (!clientes.length) return res.status(401).json({ error: 'Cuenta no válida.' });
    const [servicios] = await pool.execute(
      `SELECT sp.id_servicio_profesional FROM servicios_profesionales sp
       JOIN perfiles_profesionales p ON p.id_profesional = sp.id_profesional
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       WHERE sp.id_servicio_profesional = ? AND u.tipo_usuario = 'profesional' LIMIT 1`,
      [servicioId]
    );
    if (!servicios.length) return res.status(404).json({ error: 'El servicio ya no está disponible.' });
    // Crear siempre la solicitud con un estado valido en MySQL y MariaDB.
    const estado = 'pendiente';

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const clave = req.body.clave;
    if (typeof clave !== 'string' || !/^[a-f0-9-]{36}$/.test(clave)) {
      await conn.rollback();
      return res.status(400).json({error:'Actualiza la página antes de enviar.'});
    }
    const hash = value => crypto.createHash('sha256').update(value).digest('hex');
    const envio = hash(JSON.stringify([String(req.user.id), clave, servicioId, descripcion, direccion,
      (req.files || []).map(f => hash(f.buffer))]));
    let resultado;
    try {
      [resultado] = await conn.execute(
      `INSERT INTO solicitudes (ph_envio, id_cliente, id_servicio_profesional, descripcion, direccion, estado, fecha_solicitud)
       VALUES (?, ?, ?, ?, ?, 'pendiente', NOW())`, [envio, req.user.id, servicioId, descripcion, direccion]
      );
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      await conn.rollback();
      const [[previa]] = await conn.execute(
        'SELECT id_solicitud, estado FROM solicitudes WHERE ph_envio=? AND id_cliente=?', [envio,req.user.id]);
      if (!previa) throw error;
      return res.json({...previa, fotos:(req.files || []).length});
    }
    // Comprobar la escritura antes de confirmar la transacción.
    const [[creada]] = await conn.execute(
      'SELECT estado FROM solicitudes WHERE id_solicitud = ? LIMIT 1',
      [resultado.insertId]
    );
    if (!creada || creada.estado !== 'pendiente') {
      throw new Error('El estado inicial de la solicitud no se guardó correctamente.');
    }
    if (req.files?.length) await fs.mkdir(carpetaFotos, { recursive: true });
    for (const file of req.files || []) {
      const nombre = `${crypto.randomUUID()}.${formatos[file.mimetype].extension}`;
      const destino = path.join(carpetaFotos, nombre);
      await fs.writeFile(destino, file.buffer, { flag: 'wx' });
      archivos.push(destino);
      await conn.execute(
        `INSERT INTO fotos_solicitudes (id_solicitud, archivo, nombre_original, mime)
         VALUES (?, ?, ?, ?)`, [resultado.insertId, nombre, file.originalname.slice(0, 255), file.mimetype]
      );
    }
    await conn.commit();
    res.status(201).json({ mensaje: 'Solicitud enviada correctamente.', id_solicitud: resultado.insertId,
      estado, fotos: (req.files || []).length });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    await Promise.all(archivos.map((archivo) => fs.unlink(archivo).catch(() => {})));
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

router.post('/:id/resena', requireAuth, async (req,res,next) => {
  const rol = req.user.rol;
  const id = Number(req.params.id);
  const {nota, comentario = ''} = req.body || {};
  if (!['cliente','profesional'].includes(rol)) return res.sendStatus(403);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isInteger(nota) || nota < 1 || nota > 5 ||
      typeof comentario !== 'string' || comentario.length > 600)
    return res.status(400).json({error:'Selecciona de 1 a 5 estrellas y usa hasta 600 caracteres.'});
  try {
    const actor = rol === 'cliente' ? 's.id_cliente' : 'p.id_usuario';
    const [resultado] = await pool.execute(
      `UPDATE solicitudes s
       JOIN servicios_profesionales sp ON sp.id_servicio_profesional=s.id_servicio_profesional
       JOIN perfiles_profesionales p ON p.id_profesional=sp.id_profesional
       SET s.ph_${rol}_nota=?, s.ph_${rol}_texto=?
       WHERE s.id_solicitud=? AND ${actor}=? AND s.estado='finalizada'
         AND p.id_usuario<>s.id_cliente AND s.ph_${rol}_nota IS NULL`,
      [nota, comentario.trim(), id, req.user.id]);
    if (!resultado.affectedRows) return res.status(409).json({error:'No puedes evaluar esta solicitud o ya enviaste tu reseña. Actualiza Registros.'});
    res.status(201).json({mensaje:'Reseña guardada.'});
  } catch(error) { next(error); }
});

// El servicio identifica al profesional. No limita las áreas del perfil público.
// Se conserva únicamente la miniatura, sin los metadatos del original.
function devolverAvatar(res, filas) {
  res.set('Cache-Control','private, no-store');
  res.set('X-Content-Type-Options','nosniff');
  if (!filas.length) return res.sendStatus(404);
  if (!filas[0].ph_avatar) return res.status(204).end();
  return res.type('image/webp').send(filas[0].ph_avatar);
}

router.get('/avatar/mio', requireAuth, async(req,res,next)=>{
  try {
    const [rows]=await pool.execute('SELECT ph_avatar FROM usuarios WHERE id_usuario=?',[req.user.id]);
    devolverAvatar(res,rows);
  } catch(e){next(e);}
});

router.post('/avatar/mio', requireAuth, upload.array('fotos',1), async(req,res,next)=>{
  try {
    let imagen=null;
    if(req.body?.quitar!=='si') {
      const foto=req.files?.[0];
      if(!foto || !formatos[foto.mimetype]?.valido(foto.buffer))
        return res.status(400).json({error:'Elige una foto JPG, PNG o WebP válida.'});
      const sharp=require('sharp');
      try {
        imagen=await sharp(foto.buffer,{limitInputPixels:16000000,failOn:'warning'})
          .rotate().resize(320,320,{fit:'cover',position:'centre'}).webp({quality:82}).toBuffer();
      } catch {
        return res.status(400).json({error:'No se pudo leer la foto. Prueba con otra de hasta 16 megapíxeles.'});
      }
    }
    await pool.execute('UPDATE usuarios SET ph_avatar=? WHERE id_usuario=?',[imagen,req.user.id]);
    res.json({guardada:!!imagen});
  } catch(e){next(e);}
});

router.get('/avatar/servicio/:id', async(req,res,next)=>{
  try {
    const [rows]=await pool.execute(
      `SELECT u.ph_avatar FROM servicios_profesionales sp
       JOIN perfiles_profesionales p ON p.id_profesional=sp.id_profesional
       JOIN usuarios u ON u.id_usuario=p.id_usuario AND u.tipo_usuario='profesional'
       WHERE sp.id_servicio_profesional=?`,[req.params.id]);
    devolverAvatar(res,rows);
  } catch(e){next(e);}
});

router.get('/avatar/registro/:id', requireAuth, async(req,res,next)=>{
  try {
    const [rows]=await pool.execute(
      `SELECT u.ph_avatar FROM solicitudes s
       JOIN servicios_profesionales sp ON sp.id_servicio_profesional=s.id_servicio_profesional
       JOIN perfiles_profesionales p ON p.id_profesional=sp.id_profesional
       JOIN usuarios u ON u.id_usuario=CASE WHEN s.id_cliente=? THEN p.id_usuario ELSE s.id_cliente END
       WHERE s.id_solicitud=? AND (s.id_cliente=? OR p.id_usuario=?)`,
      [req.user.id,req.params.id,req.user.id,req.user.id]);
    devolverAvatar(res,rows);
  } catch(e){next(e);}
});

const calendario = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit'});
function disponibilidad({desde,hasta},hoy=calendario.format(new Date())) {
  if (!desde || !hasta || hasta<hoy) return {ocupado:false,desde:null,hasta:null};
  return {ocupado:desde<=hoy,desde,hasta};
}
function fechaValida(v) {
  return typeof v==='string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
}
const fechasPublicas='CAST(p.ph_desde AS CHAR) AS desde, CAST(p.ph_hasta AS CHAR) AS hasta';
router.get('/disponibilidad',requireAuth,async(req,res,next)=>{
  if(req.user.rol!=='profesional')return res.sendStatus(403);
  try {
    const [[p]]=await pool.execute('SELECT '+fechasPublicas+' FROM perfiles_profesionales p WHERE p.id_usuario=?',[req.user.id]);
    if(!p)return res.sendStatus(404);
    const hoy=calendario.format(new Date());
    res.set('Cache-Control','no-store');
    res.json({...disponibilidad(p,hoy),hoy});
  } catch(e){next(e);}
});
router.patch('/disponibilidad',requireAuth,async(req,res,next)=>{
  if(req.user.rol!=='profesional')return res.sendStatus(403);
  const {desde,hasta}=req.body||{};
  const hoy=calendario.format(new Date());
  if(!(desde===null && hasta===null) &&
     (!fechaValida(desde)||!fechaValida(hasta)||desde>hasta||hasta<hoy))
    return res.status(400).json({error:'Revisa ambas fechas. El fin debe ser hoy o posterior y no puede ser anterior al inicio.'});
  try {
    const [r]=await pool.execute('UPDATE perfiles_profesionales SET ph_desde=?, ph_hasta=? WHERE id_usuario=?',[desde,hasta,req.user.id]);
    if(!r.affectedRows)return res.sendStatus(404);
    res.json({...disponibilidad({desde,hasta},hoy),hoy});
  } catch(e){next(e);}
});

router.get('/directorio',async(req,res,next)=>{
  try {
    const [filas]=await pool.execute(
      `SELECT p.id_profesional,u.nombre,sp.id_servicio_profesional,cat.id_categoria_servicio,
        cat.nombre AS categoria, ${fechasPublicas}, r.total,r.promedio
       FROM perfiles_profesionales p
       JOIN usuarios u ON u.id_usuario=p.id_usuario AND u.tipo_usuario='profesional'
       JOIN servicios_profesionales sp ON sp.id_profesional=p.id_profesional
       JOIN categorias_servicios cat ON cat.id_categoria_servicio=sp.id_categoria_servicio
       LEFT JOIN (
         SELECT a.id_profesional, COUNT(*) AS total, AVG(s.ph_cliente_nota) AS promedio
         FROM solicitudes s JOIN servicios_profesionales a ON a.id_servicio_profesional=s.id_servicio_profesional
         WHERE s.estado='finalizada' AND s.ph_cliente_nota IS NOT NULL GROUP BY a.id_profesional
       ) r ON r.id_profesional=p.id_profesional
       ORDER BY u.nombre,p.id_profesional,cat.nombre`);
    const mapa=new Map();
    const hoy=calendario.format(new Date());
    for(const f of filas){
      if(!mapa.has(f.id_profesional))mapa.set(f.id_profesional,{
        profesional:f.nombre,disponibilidad:disponibilidad(f,hoy),
        total:Number(f.total)||0,promedio:f.promedio==null?null:Number(f.promedio),servicios:[]
      });
      const {id_servicio_profesional,id_categoria_servicio,categoria}=f;
      mapa.get(f.id_profesional).servicios.push({id_servicio_profesional,id_categoria_servicio,categoria});
    }
    res.set('Cache-Control','no-store');
    res.json({profesionales:[...mapa.values()].sort((a,b)=>Number(a.disponibilidad.ocupado)-Number(b.disponibilidad.ocupado))});
  } catch(e){next(e);}
});

router.get('/perfil-publico/:servicio', async (req,res,next) => {
  const id = Number(req.params.servicio);
  if (!Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({error:'Servicio inválido.'});
  try {
    const [filas] = await pool.execute(
      `SELECT u.nombre, p.descripcion, ${fechasPublicas}, sp.id_servicio_profesional,
              cat.nombre AS categoria, sp.descripcion AS descripcion_servicio
       FROM servicios_profesionales origen
       JOIN perfiles_profesionales p ON p.id_profesional=origen.id_profesional
       JOIN usuarios u ON u.id_usuario=p.id_usuario AND u.tipo_usuario='profesional'
       JOIN servicios_profesionales sp ON sp.id_profesional=p.id_profesional
       JOIN categorias_servicios cat ON cat.id_categoria_servicio=sp.id_categoria_servicio
       WHERE origen.id_servicio_profesional=?
       ORDER BY cat.nombre, sp.id_servicio_profesional`, [id]);
    if (!filas.length)
      return res.status(404).json({error:'Este servicio ya no está disponible. Actualiza el catálogo.'});
    res.set('Cache-Control','no-store');
    res.json({
      disponibilidad: disponibilidad(filas[0]),
      profesional: filas[0].nombre,
      descripcion_profesional: filas[0].descripcion,
      servicios: filas.map(({id_servicio_profesional,categoria,descripcion_servicio}) =>
        ({id_servicio_profesional,categoria,descripcion_servicio}))
    });
  } catch(error) { next(error); }
});

router.get('/resenas/:servicio', async (req,res,next) => {
  const id = Number(req.params.servicio);
  if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(400);
  try {
    const valor = req.query.pagina ?? '1';
    if (typeof valor !== 'string' || !/^[1-9][0-9]*$/.test(valor) || !Number.isSafeInteger(Number(valor)))
      return res.status(400).json({error:'Página inválida.'});
    const base = `FROM solicitudes s
      JOIN servicios_profesionales sp ON sp.id_servicio_profesional=s.id_servicio_profesional
      JOIN categorias_servicios cat ON cat.id_categoria_servicio=sp.id_categoria_servicio
      JOIN servicios_profesionales elegido ON elegido.id_profesional=sp.id_profesional
      WHERE elegido.id_servicio_profesional=? AND s.estado='finalizada' AND s.ph_cliente_nota IS NOT NULL`;
    const [[resumen]] = await pool.execute(
      'SELECT COUNT(*) AS total, ROUND(AVG(s.ph_cliente_nota),1) AS promedio '+base,[id]);
    const paginas = Math.max(1, Math.ceil(Number(resumen.total)/10));
    const pagina = Math.min(Number(valor), paginas);
    const desplazamiento = (pagina-1)*10;
    const [opiniones] = await pool.execute(
      'SELECT cat.nombre AS categoria, s.ph_cliente_nota AS nota, s.ph_cliente_texto AS texto '+base+' ORDER BY s.id_solicitud DESC LIMIT 10 OFFSET '+desplazamiento,[id]);
    res.json({...resumen, pagina, paginas, opiniones});
  } catch(error) { next(error); }
});

require('./presupuestos')(router, pool, requireAuth, multer({storage:multer.memoryStorage(),limits:{files:3,fileSize:maxBytes,fields:1,fieldSize:48*1024}}), formatos);

router.use((err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      error: err.code === 'LIMIT_FILE_SIZE' ? 'Cada foto puede pesar hasta 3 MB.' : 'Máximo 3 fotos por solicitud.'
    });
  }
  if (err.message === 'Solo se permiten imágenes JPG, PNG o WebP.') {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

module.exports = router;
