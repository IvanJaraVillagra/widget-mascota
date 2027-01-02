// widget-mascota: comidas, pastillas y vacunas
// MASCOTA llega desde el script corto instalado en cada iPhone.
// Los datos viven en una lista de Recordatorios con su mismo nombre.


const LISTA = MASCOTA
const CLAVE = MASCOTA.toLowerCase().replace(/[^a-z0-9áéíóúüñ]/g, "")
const HORA_CUIDADOS = 10 // hora del aviso de pastillas y vacunas
const CORTE = 4 // el dia de Moka parte a las 4 AM
const MAX_AVISOS = 50 // iOS admite 64 avisos programados por app

// Colores: claro, oscuro
const TEMA = {
  fondo1: ["#FFFDF9", "#3A2A20"], // blanco de su pelaje
  fondo2: ["#F3DFC8", "#211813"],
  texto: ["#3A2820", "#FBF1E6"], // nariz
  suave: ["#80695A", "#C2AC9B"],
  acento: ["#A9602B", "#E5A266"], // manchas caramelo
  boton: ["#E9DDF3", "#54435F"], // polerón lila
  alerta: ["#B3261E", "#FF8A80"],
  listo: ["#2F7462", "#8FD3BF"], // arnés menta
  // El 🪮 es gris oscuro: su botón es claro también en modo oscuro
  cepilloFalta: ["#E9DDF3", "#B5A3C7"],
  cepilloListo: ["#BFF0E0", "#D2F7EB"],
  cepilloBorde: ["#1E9E77", "#2FBF92"]
}

const TIPOS = {
  comida: { icono: "🍽️", nombre: "Comida" },
  pastilla: { icono: "💊", nombre: "Pastilla" },
  vacuna: { icono: "💉", nombre: "Vacuna" },
  otro: { icono: "🐾", nombre: "Otro" }
}

// ---------- Fechas ----------

function dosDigitos(n) {
  return String(n).padStart(2, "0")
}

function hhmm(d) {
  return dosDigitos(d.getHours()) + ":" + dosDigitos(d.getMinutes())
}

function ddmmaaaa(d) {
  return dosDigitos(d.getDate()) + "/" + dosDigitos(d.getMonth() + 1) + "/" + d.getFullYear()
}

function medianoche(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

// Dia de Moka: antes de las 4 AM todavia cuenta como el dia anterior
function diaMoka(d) {
  const x = new Date(d)
  if (x.getHours() < CORTE) x.setDate(x.getDate() - 1)
  return medianoche(x)
}

function horaEnDia(dia, hora) {
  const partes = hora.split(":").map(Number)
  const x = new Date(dia)
  if (partes[0] < CORTE) x.setDate(x.getDate() + 1)
  x.setHours(partes[0], partes[1], 0, 0)
  return x
}

function sumar(fecha, n, unidad) {
  const x = new Date(fecha)
  if (unidad === "dia") {
    x.setDate(x.getDate() + n)
    return x
  }
  const meses = unidad === "ano" ? n * 12 : n
  const dia = x.getDate()
  x.setDate(1)
  x.setMonth(x.getMonth() + meses)
  const ultimo = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()
  x.setDate(Math.min(dia, ultimo))
  return x
}

function diasEntre(a, b) {
  return Math.round((medianoche(b) - medianoche(a)) / 86400000)
}

function aLaHoraDeAviso(fecha) {
  const x = new Date(fecha)
  x.setHours(HORA_CUIDADOS, 0, 0, 0)
  return x
}

// ---------- Datos en Recordatorios ----------

function textoFrecuencia(cfg) {
  if (cfg.tipo === "comida") return "Todos los días a las " + cfg.hora
  if (!cfg.cada) return "Una sola vez"
  const nombres = { dia: ["día", "días"], mes: ["mes", "meses"], ano: ["año", "años"] }
  return "Cada " + cfg.cada + " " + nombres[cfg.unidad][cfg.cada === 1 ? 0 : 1]
}

function leerCfg(r) {
  const m = (r.notes || "").match(/#moka (\{.*\})/)
  if (m) {
    try {
      return JSON.parse(m[1])
    } catch (e) {}
  }
  return { id: r.identifier, tipo: "otro", cada: 0, unidad: "dia", previos: [], insistir: 0 }
}

function escribirCfg(r, cfg) {
  const lineas = [textoFrecuencia(cfg)]
  if (cfg.baja) lineas.push("Eliminado del widget")
  else if (cfg.hecho) lineas.push("Hecho por " + cfg.por + " el " + ddmmaaaa(new Date(cfg.hecho)))
  lineas.push("No borrar la línea de abajo, la usa el widget:")
  lineas.push("#moka " + JSON.stringify(cfg))
  r.notes = lineas.join("\n")
}

function sinHecho(cfg) {
  const c = Object.assign({}, cfg)
  delete c.hecho
  delete c.por
  return c
}

async function buscarLista() {
  const iguales = (await Calendar.forReminders()).filter(c => c.title.trim() === LISTA)
  if (iguales.length === 0) throw new Error("No encuentro la lista " + LISTA + " en Recordatorios.")
  if (iguales.length > 1) throw new Error("Hay más de una lista llamada " + LISTA + ". Deja solo una.")
  return iguales[0]
}

function crearRecordatorio(lista, nombre, cfg, vence) {
  const r = new Reminder()
  r.calendar = lista
  r.title = nombre
  escribirCfg(r, sinHecho(cfg))
  r.dueDateIncludesTime = true
  r.dueDate = vence
  r.save()
  return r
}

function fechaHecho(r, cfg) {
  return cfg.hecho ? new Date(cfg.hecho) : r.completionDate
}

function siguienteFecha(cfg, hecho) {
  if (cfg.tipo === "comida") {
    const manana = diaMoka(hecho)
    manana.setDate(manana.getDate() + 1)
    return horaEnDia(manana, cfg.hora)
  }
  return aLaHoraDeAviso(sumar(hecho, cfg.cada, cfg.unidad))
}

// Quién dio la última comida. Si los dos la marcaron el mismo día, vale la primera.
// También se mira la copia que guarda el recordatorio siguiente: si los dos iPhone
// marcan el mismo recordatorio sin haberse sincronizado, uno borra el nombre del otro.
function registroComida(g) {
  const todos = []
  for (const r of g.hechos) {
    const cfg = leerCfg(r)
    if (cfg.tipo === "comida" && !cfg.baja) todos.push({ fecha: fechaHecho(r, cfg), por: cfg.por || "" })
  }
  for (const r of g.pendientes) {
    const cfg = leerCfg(r)
    if (cfg.tipo === "comida" && cfg.previo) todos.push({ fecha: new Date(cfg.previo.hecho), por: cfg.previo.por || "" })
  }
  let mejor = null
  for (const x of todos) {
    const d = mejor ? diaMoka(x.fecha) - diaMoka(mejor.fecha) : 1
    if (d > 0 || (d === 0 && x.fecha < mejor.fecha)) mejor = x
  }
  return mejor
}

function conPrevio(cfg, registro) {
  if (cfg.tipo !== "comida" || !registro) return cfg
  return Object.assign({}, cfg, { previo: { hecho: registro.fecha.toISOString(), por: registro.por } })
}

// Un grupo por cosa que recordar: lo pendiente y lo ultimo hecho
async function leerGrupos(lista) {
  const ahora = new Date()
  const desde = sumar(ahora, -400, "dia")
  const hasta = sumar(ahora, 1, "dia")
  const pendientes = await Reminder.allIncomplete([lista])
  const hechos = await Reminder.completedBetween(desde, hasta, [lista])
  const mapa = {}
  const grupo = id => {
    if (!mapa[id]) mapa[id] = { id: id, pendientes: [], hechos: [], ultimo: null }
    return mapa[id]
  }
  const aparte = r => r.title.startsWith("PRUEBA") || leerCfg(r).snack || leerCfg(r).cepillado
  for (const r of pendientes) {
    if (!aparte(r)) grupo(leerCfg(r).id).pendientes.push(r)
  }
  for (const r of hechos) {
    if (aparte(r) || !r.completionDate) continue
    const g = grupo(leerCfg(r).id)
    g.hechos.push(r)
    if (!g.ultimo || r.completionDate > g.ultimo.completionDate) g.ultimo = r
  }
  const grupos = []
  for (const g of Object.values(mapa)) {
    g.pendientes.sort((a, b) => {
      const d = (a.dueDate || 0) - (b.dueDate || 0)
      return d !== 0 ? d : (a.identifier < b.identifier ? -1 : 1)
    })
    g.registro = registroComida(g)
    g.comioHoy = !!g.registro && +diaMoka(g.registro.fecha) === +diaMoka(ahora)
    // Si ya comió, lo de hoy que siga pendiente es algo que falta sincronizar
    const futuros = g.pendientes.filter(r => r.dueDate && diaMoka(r.dueDate) > diaMoka(ahora))
    g.pendiente = (g.comioHoy && futuros[0]) || g.pendientes[0] || null
    const base = g.pendiente || g.ultimo
    g.cfg = leerCfg(base)
    g.nombre = base.title
    g.cfgUltimo = g.ultimo ? leerCfg(g.ultimo) : null
    if (!g.pendiente && g.cfgUltimo.baja) continue
    grupos.push(g)
  }
  return grupos
}

// Arregla lo que quedo a medias: duplicados, comidas de ayer
// y tareas marcadas directo en la app Recordatorios.
async function ordenar(lista) {
  const ahora = new Date()
  const hoy = diaMoka(ahora)
  let cambios = false
  for (const g of await leerGrupos(lista)) {
    const r = g.pendiente
    // Lo de hoy no se borra si ya comió: puede ser el registro del otro iPhone en camino
    const sobras = g.pendientes.filter(x => x !== r && !(g.comioHoy && x.dueDate && +diaMoka(x.dueDate) === +hoy))
    if (sobras.length) {
      if (g.registro && g.cfg.tipo === "comida") {
        g.cfg = conPrevio(g.cfg, g.registro)
        escribirCfg(r, g.cfg)
        r.save()
      }
      sobras.forEach(x => x.remove())
      cambios = true
    }
    if (r && g.cfg.tipo === "comida" && r.dueDate && diaMoka(r.dueDate) < hoy) {
      r.dueDate = horaEnDia(hoy, g.cfg.hora)
      r.save()
      cambios = true
    }
    // Se esperan 2 minutos por si el otro iPhone ya creo el siguiente
    const reposo = g.ultimo && ahora - g.ultimo.completionDate > 120000
    if (!r && reposo && (g.cfg.cada || g.cfg.tipo === "comida")) {
      let vence = siguienteFecha(g.cfg, fechaHecho(g.ultimo, g.cfg))
      if (g.cfg.tipo === "comida" && diaMoka(vence) < hoy) vence = horaEnDia(hoy, g.cfg.hora)
      crearRecordatorio(lista, g.nombre, conPrevio(g.cfg, g.registro), vence)
      cambios = true
    }
  }
  return cambios
}

async function cargar(lista) {
  await ordenar(lista)
  return await leerGrupos(lista)
}

function completar(lista, g, fecha, quien) {
  const r = g.pendiente
  const cfg = Object.assign({}, g.cfg, { hecho: fecha.toISOString(), por: quien })
  escribirCfg(r, cfg)
  r.isCompleted = true
  r.save()
  if (cfg.cada || cfg.tipo === "comida") {
    crearRecordatorio(lista, g.nombre, conPrevio(g.cfg, { fecha: fecha, por: quien }), siguienteFecha(g.cfg, fecha))
  }
}

function deshacer(g) {
  g.pendientes.forEach(r => r.remove())
  if (g.cfg.tipo === "comida") {
    // Si quedó marcada dos veces el mismo día, se deshacen las dos
    const dia = +diaMoka(fechaHecho(g.ultimo, g.cfgUltimo))
    g.hechos.filter(r => r !== g.ultimo && +diaMoka(fechaHecho(r, leerCfg(r))) === dia).forEach(r => r.remove())
  }
  escribirCfg(g.ultimo, sinHecho(g.cfgUltimo))
  g.ultimo.isCompleted = false
  g.ultimo.save()
}

// ---------- Snacks y cepillado ----------

// Cada snack o cepillado es su propio recordatorio ya completado. Así, si los dos iPhone
// marcan sin haberse sincronizado, ninguno pisa al otro. "clase" es "snack" o "cepillado"
async function leerMarcas(lista, clase) {
  const ahora = new Date()
  const hechos = await Reminder.completedBetween(sumar(ahora, -60, "dia"), sumar(ahora, 1, "dia"), [lista])
  return hechos.filter(r => leerCfg(r)[clase])
}

async function marcasDeHoy(lista, clase) {
  const hoy = +diaMoka(new Date())
  return (await leerMarcas(lista, clase)).filter(r => +diaMoka(fechaHecho(r, leerCfg(r))) === hoy)
}

async function agregarMarca(lista, clase, titulo, nota) {
  const ahora = new Date()
  // Solo importa lo de hoy: se borran las de antes de ayer para no llenar la lista
  const ayer = sumar(diaMoka(ahora), -1, "dia")
  for (const r of await leerMarcas(lista, clase)) {
    if (diaMoka(fechaHecho(r, leerCfg(r))) < ayer) r.remove()
  }
  // "baja" hace que un iPhone con la versión anterior lo ignore en vez de mostrarlo
  const cfg = { id: clase, tipo: "otro", cada: 0, unidad: "dia", [clase]: true, baja: true, hecho: ahora.toISOString() }
  const r = new Reminder()
  r.calendar = lista
  r.title = titulo
  r.notes = nota + "\n#moka " + JSON.stringify(cfg)
  r.isCompleted = true
  r.save()
}

async function contarSnacks(lista) {
  return (await marcasDeHoy(lista, "snack")).length
}

async function sumarSnack(lista) {
  await agregarMarca(lista, "snack", "Snack", "Snack contado por el widget")
}

async function estaCepillada(lista) {
  return (await marcasDeHoy(lista, "cepillado")).length > 0
}

// Repetir el mismo toque no cambia nada: pide un estado, no "lo contrario"
async function ponerCepillado(lista, listo) {
  const hoy = await marcasDeHoy(lista, "cepillado")
  if (!listo) hoy.forEach(r => r.remove())
  else if (!hoy.length) await agregarMarca(lista, "cepillado", "Cepillado", "Cepillado marcado en el widget")
}

function rutaSnack() {
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), CLAVE + "-snack.txt")
}

// Cada dibujo del widget trae un botón + distinto, que vale una sola vez:
// si iOS repite el mismo toque, no se cuenta dos veces
function toqueNuevo(toque) {
  const fm = FileManager.local()
  if (fm.fileExists(rutaSnack()) && fm.readString(rutaSnack()) === toque) return false
  fm.writeString(rutaSnack(), toque)
  return true
}

// ---------- Estado para mostrar ----------

function estado(g) {
  const ahora = new Date()
  const hoy = diaMoka(ahora)
  const vence = g.pendiente ? g.pendiente.dueDate : null

  if (g.cfg.tipo === "comida") {
    if (g.comioHoy) {
      const x = g.registro
      return { clase: "listo", texto: "✅ " + hhmm(x.fecha) + (x.por ? " " + x.por : ""), hecho: x.fecha, orden: 1 }
    }
    const tocaHoy = vence && diaMoka(vence) <= hoy
    if (tocaHoy) {
      const tarde = ahora - vence > 30 * 60000
      return { clase: tarde ? "alerta" : "pendiente", texto: (tarde ? "sin marcar " : "") + g.cfg.hora, orden: 1 }
    }
    return { clase: "suave", texto: "mañana " + g.cfg.hora, orden: 1 }
  }

  if (!g.pendiente) return { clase: "listo", texto: "✅ hecho", orden: 3 }
  if (!vence) return { clase: "suave", texto: "sin fecha", orden: 3 }
  const dias = diasEntre(ahora, vence)
  if (dias < 0) return { clase: "alerta", texto: "hace " + -dias + (dias === -1 ? " día" : " días"), orden: 0 }
  if (dias === 0) return { clase: "alerta", texto: "hoy", orden: 0 }
  if (dias === 1) return { clase: "pendiente", texto: "mañana", orden: 2 }
  if (dias <= 60) return { clase: dias <= 7 ? "pendiente" : "suave", texto: "en " + dias + " días", orden: 2 }
  return { clase: "suave", texto: ddmmaaaa(vence), orden: 2 }
}

function visibles(grupos) {
  const hoy = medianoche(new Date())
  return grupos
    .filter(g => g.pendiente || g.cfg.cada || g.cfg.tipo === "comida" || g.ultimo.completionDate >= hoy)
    .map(g => Object.assign(g, { estado: estado(g) }))
    .sort((a, b) => {
      if (a.estado.orden !== b.estado.orden) return a.estado.orden - b.estado.orden
      if (a.cfg.tipo === "comida" && b.cfg.tipo === "comida") return a.cfg.hora < b.cfg.hora ? -1 : 1
      const fa = a.pendiente && a.pendiente.dueDate ? a.pendiente.dueDate : Infinity
      const fb = b.pendiente && b.pendiente.dueDate ? b.pendiente.dueDate : Infinity
      return fa === fb ? 0 : fa - fb
    })
}

// ---------- Avisos previos y de atraso (en este iPhone) ----------

async function programarAvisos(grupos) {
  const ahora = new Date()
  const avisos = []
  for (const g of grupos) {
    if (g.cfg.tipo === "comida" || !g.pendiente || !g.pendiente.dueDate) continue
    const vence = g.pendiente.dueDate
    for (const n of g.cfg.previos || []) {
      const f = sumar(vence, -n, "dia")
      const falta = n === 1 ? "Mañana toca" : "En " + n + " días toca"
      if (f > ahora) avisos.push({ g: g, f: f, texto: falta + ": " + g.nombre })
    }
    const paso = g.cfg.insistir || 0
    let puestos = 0
    for (let k = 1; paso && puestos < 5 && k < 2000; k++) {
      const f = sumar(vence, k * paso, "dia")
      if (f <= ahora) continue
      const dias = k * paso
      avisos.push({ g: g, f: f, texto: g.nombre + " lleva " + dias + (dias === 1 ? " día" : " días") + " de atraso" })
      puestos++
    }
  }
  avisos.sort((a, b) => a.f - b.f)
  const viejos = (await Notification.allPending()).filter(n => n.identifier.startsWith(CLAVE + "-"))
  if (viejos.length) await Notification.removePending(viejos.map(n => n.identifier))
  for (const a of avisos.slice(0, MAX_AVISOS)) {
    const n = new Notification()
    n.identifier = CLAVE + "-" + a.g.id + "-" + a.f.getTime()
    n.threadIdentifier = CLAVE
    n.title = TIPOS[a.g.cfg.tipo].icono + " " + MASCOTA
    n.body = a.texto
    n.openURL = enlace("item", a.g.id)
    n.setTriggerDate(a.f)
    await n.schedule()
  }
}

// ---------- Ajustes de este iPhone ----------

function ajuste(clave) {
  return Keychain.contains(clave) ? Keychain.get(clave) : ""
}

function rutaFoto() {
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), CLAVE + "-foto.png")
}

// El widget puede mostrar por un rato la vista de veterinarias
const DURA_VISTA = 2 * 60000
const VET_CERCA = "veterinaria cerca de mí"
const VET_URGENCIA = "veterinaria urgencia 24 horas cerca de mí"

function rutaVista() {
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), CLAVE + "-vista.txt")
}

function cambiarVista(abierta) {
  FileManager.local().writeString(rutaVista(), abierta ? String(Date.now()) : "0")
}

// Hora en que se cierra la vista de veterinarias, o 0 si no está abierta
function cierreVista() {
  const fm = FileManager.local()
  if (!fm.fileExists(rutaVista())) return 0
  const cierre = Number(fm.readString(rutaVista())) + DURA_VISTA
  return cierre > Date.now() ? cierre : 0
}

// Comida que espera confirmación en el widget de este iPhone
const DURA_CONFIRMAR = 2 * 60000

function rutaConfirmar() {
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), CLAVE + "-confirmar.txt")
}

function pedirConfirmar(id) {
  FileManager.local().writeString(rutaConfirmar(), id ? Date.now() + " " + id : "")
}

// La comida por confirmar y la hora en que caduca la pregunta, o null
function porConfirmar() {
  const fm = FileManager.local()
  if (!fm.fileExists(rutaConfirmar())) return null
  const m = fm.readString(rutaConfirmar()).match(/^(\d+) (.+)$/)
  if (!m) return null
  const cierre = Number(m[1]) + DURA_CONFIRMAR
  return cierre > Date.now() ? { id: m[2], cierre: cierre } : null
}

function urlMapa(busqueda) {
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(busqueda)
}

function urlWhatsApp(nombre, quien, fecha) {
  const texto = MASCOTA + " ya comió 🐶 " + nombre + ", " + hhmm(fecha) + ", le dio " + quien
  return "whatsapp://send?phone=" + ajuste("moka-whatsapp") + "&text=" + encodeURIComponent(texto)
}

function enlace(accion, id) {
  const base = URLScheme.forRunningScript()
  const union = base.includes("?") ? "&" : "?"
  return base + union + "accion=" + accion + (id ? "&id=" + encodeURIComponent(id) : "")
}

// ---------- Widget ----------

function color(nombre) {
  return Color.dynamic(new Color(TEMA[nombre][0]), new Color(TEMA[nombre][1]))
}

function ponerTexto(donde, texto, fuente, nombreColor) {
  const t = donde.addText(texto)
  t.font = fuente
  t.textColor = color(nombreColor)
  t.lineLimit = 1
  t.minimumScaleFactor = 0.7
  return t
}

function ponerFondo(w) {
  const g = new LinearGradient()
  g.colors = [color("fondo1"), color("fondo2")]
  g.locations = [0, 1]
  w.backgroundGradient = g
}

// Carita de Moka, se usa mientras no se elija una foto
function dibujarMoka() {
  const d = new DrawContext()
  d.size = new Size(200, 200)
  d.opaque = false
  d.respectScreenScale = false
  const ovalo = (hex, x, y, ancho, alto) => {
    d.setFillColor(new Color(hex))
    d.fillEllipse(new Rect(x, y, ancho, alto))
  }
  ovalo("#A9D3C6", 0, 0, 200, 200) // fondo menta
  ovalo("#C9A9DE", 42, 146, 116, 80) // polerón lila
  ovalo("#B06A34", 14, 48, 56, 78) // orejas
  ovalo("#B06A34", 130, 48, 56, 78)
  ovalo("#FFFDF9", 46, 30, 108, 130) // cara
  ovalo("#CE8D54", 48, 40, 46, 64) // manchas
  ovalo("#CE8D54", 106, 40, 46, 64)
  ovalo("#FFFDF9", 84, 28, 32, 100) // línea blanca
  ovalo("#FFFDF9", 64, 98, 72, 62) // hocico
  ovalo("#2B1D17", 66, 70, 18, 20) // ojos
  ovalo("#2B1D17", 116, 70, 18, 20)
  ovalo("#FFFFFF", 71, 73, 6, 6)
  ovalo("#FFFFFF", 121, 73, 6, 6)
  ovalo("#E58A93", 90, 130, 20, 24) // lengua
  ovalo("#FFFDF9", 78, 116, 44, 22)
  ovalo("#2B1D17", 86, 102, 28, 21) // nariz
  return d.getImage()
}

function ponerFoto(donde, lado) {
  const fm = FileManager.local()
  const hayFoto = fm.fileExists(rutaFoto())
  const i = donde.addImage(hayFoto ? fm.readImage(rutaFoto()) : dibujarMoka())
  i.imageSize = new Size(lado, lado)
  i.cornerRadius = lado / 2
  i.borderWidth = 2
  i.borderColor = color("acento")
}

// Primer toque: la fila pregunta. Solo "Ya comió" registra
function ponerPregunta(f, g) {
  ponerTexto(f, "¿" + g.nombre + "?", Font.semiboldSystemFont(13), "texto")
  f.addSpacer()
  const boton = (texto, fondo, letra, titulo, id) => {
    const b = f.addStack()
    b.setPadding(3, 9, 3, 9)
    b.cornerRadius = 9
    b.backgroundColor = color(fondo)
    b.setAction(titulo, { id: id })
    const t = b.addText(texto)
    t.font = Font.boldSystemFont(12)
    t.lineLimit = 1
    t.minimumScaleFactor = 0.7
    t.textColor = letra
  }
  boton("Ya comió", "listo", Color.dynamic(new Color("#FFFFFF"), new Color("#1E1611")), "Confirmar " + g.nombre, "si:" + g.id)
  boton("No", "fondo1", color("texto"), "Cancelar", "no")
}

// Contador de snacks de hoy. El enlace va solo en el botón +
function ponerSnacks(donde, snacks, alto) {
  const f = donde.addStack()
  f.centerAlignContent()
  f.setPadding(alto, 8, alto, 8)
  f.spacing = 6
  f.addText("🦴").font = Font.systemFont(13)
  ponerTexto(f, "Snacks hoy", Font.semiboldSystemFont(13), "texto")
  f.addSpacer()
  ponerTexto(f, String(snacks), Font.boldSystemFont(15), "acento")
  const b = f.addStack()
  b.size = new Size(40, 22)
  b.centerAlignContent()
  b.cornerRadius = 11
  b.backgroundColor = color("acento")
  if (typeof b.setAction === "function") b.setAction("Sumar snack", { id: "snack:" + UUID.string() })
  else b.url = enlace("snack")
  const t = b.addText("+")
  t.font = Font.boldSystemFont(16)
  t.lineLimit = 1
  t.textColor = Color.dynamic(new Color("#FFFFFF"), new Color("#1E1611"))
}

// Cepillado de hoy: lila y apagado si falta, verde claro con borde si ya está. Otro toque lo desmarca
function ponerCepillo(donde, cepillada) {
  const b = donde.addStack()
  b.size = new Size(24, 24)
  b.centerAlignContent()
  b.cornerRadius = 12
  b.backgroundColor = color(cepillada ? "cepilloListo" : "cepilloFalta")
  if (cepillada) {
    b.borderWidth = 2
    b.borderColor = color("cepilloBorde")
  }
  if (typeof b.setAction === "function") {
    b.setAction(cepillada ? "Desmarcar cepillado" : "Marcar cepillado", { id: cepillada ? "cepillo:no" : "cepillo:si" })
  } else b.url = enlace("cepillo")
  const t = b.addText("🪮")
  t.font = Font.systemFont(12)
  t.lineLimit = 1
  t.minimumScaleFactor = 0.7
  t.textOpacity = cepillada ? 1 : 0.5
}

function ponerFila(donde, g, alto) {
  const e = g.estado
  const f = donde.addStack()
  f.centerAlignContent()
  f.setPadding(alto, 8, alto, 8)
  f.cornerRadius = 10
  f.spacing = 6
  const registrable = g.cfg.tipo === "comida" && (e.clase === "pendiente" || e.clase === "alerta")
  if (registrable) f.backgroundColor = color("boton")
  const espera = registrable && porConfirmar()
  if (espera && espera.id === g.id) return ponerPregunta(f, g)
  // Media hora para avisar por WhatsApp lo que se registró en este iPhone
  const quien = ajuste("moka-nombre") || "alguien"
  const avisable = e.hecho && ajuste("moka-whatsapp") && g.registro.por === quien && new Date() - e.hecho < 30 * 60000
  // Con el botón Avisar, el enlace de la fila va en su propio bloque: si envuelve
  // también al botón, el iPhone abre el de la fila y nunca llega a WhatsApp
  const info = avisable ? f.addStack() : f
  if (avisable) {
    info.centerAlignContent()
    info.spacing = 6
  }
  info.addText(TIPOS[g.cfg.tipo].icono).font = Font.systemFont(13)
  ponerTexto(info, g.nombre, Font.semiboldSystemFont(13), "texto")
  info.addSpacer()
  ponerTexto(info, avisable ? "✅ " + hhmm(e.hecho) : e.texto, Font.mediumSystemFont(12), e.clase === "pendiente" ? "acento" : e.clase)
  if (avisable) {
    const b = f.addStack()
    b.setPadding(3, 8, 3, 8)
    b.cornerRadius = 9
    b.backgroundColor = color("listo")
    b.url = enlace("avisar", g.id)
    const t = b.addText("💬 Avisar")
    t.font = Font.boldSystemFont(11)
    t.lineLimit = 1
    t.textColor = Color.dynamic(new Color("#FFFFFF"), new Color("#1E1611"))
  }

  // La comida se registra sin salir del widget (iOS 17 o superior)
  if (registrable && typeof f.setAction === "function") {
    f.setAction("Registrar " + g.nombre, { id: "dar:" + g.id })
  } else {
    info.url = enlace(registrable ? "dar" : "item", g.id)
  }
}

function resumen(items) {
  const comidas = items.filter(g => g.cfg.tipo === "comida")
  const falta = comidas.find(g => g.estado.clase === "pendiente" || g.estado.clase === "alerta")
  if (falta) return "Falta " + falta.nombre.toLowerCase()
  return comidas.some(g => g.estado.clase === "listo") ? "Pancita llena" : ""
}

function armarWidget(grupos, familia, snacks, cepillada) {
  const items = visibles(grupos)
  const w = new ListWidget()
  ponerFondo(w)
  const espera = porConfirmar()
  w.refreshAfterDate = new Date(espera ? espera.cierre : Date.now() + 10 * 60000)

  if (familia === "small") {
    w.setPadding(12, 12, 12, 12)
    w.url = enlace("menu")
    ponerFoto(w, 52)
    w.addSpacer(6)
    ponerTexto(w, LISTA, Font.boldSystemFont(15), "texto")
    items.slice(0, 2).forEach(g => {
      const e = g.estado
      ponerTexto(w, g.nombre + " " + e.texto, Font.mediumSystemFont(11), e.clase === "pendiente" ? "acento" : e.clase)
    })
    ponerTexto(w, "🦴 Snacks hoy: " + snacks, Font.mediumSystemFont(11), "suave")
    return w
  }

  const max = familia === "large" ? 9 : 4
  w.setPadding(12, 12, 12, 10)
  const cuerpo = w.addStack()
  cuerpo.centerAlignContent()
  cuerpo.spacing = 8

  const lado = cuerpo.addStack()
  lado.layoutVertically()
  lado.size = new Size(104, 0)
  lado.spacing = 4
  const centrar = poner => {
    const s = lado.addStack()
    s.addSpacer()
    poner(s)
    s.addSpacer()
  }
  centrar(s => {
    s.url = enlace("menu")
    ponerFoto(s, 62)
  })
  centrar(s => ponerTexto(s, LISTA, Font.boldSystemFont(15), "texto"))
  const frase = items.length > max ? "y " + (items.length - max) + " más" : resumen(items)
  if (frase) centrar(s => ponerTexto(s, frase, Font.systemFont(10), "suave"))
  // Ancho fijo y una sola línea para que el texto no se corte
  const botones = lado.addStack()
  botones.spacing = 3
  const boton = (texto, ancho, accion, letra) => {
    const b = botones.addStack()
    b.size = new Size(ancho, 24)
    b.centerAlignContent()
    b.cornerRadius = 12
    b.backgroundColor = color("acento")
    if (accion === "vet" && typeof b.setAction === "function") b.setAction("Veterinarias", { id: "vet" })
    else b.url = enlace(accion)
    const t = b.addText(texto)
    t.font = Font.boldSystemFont(letra)
    t.lineLimit = 1
    t.minimumScaleFactor = 0.7
    t.textColor = Color.dynamic(new Color("#FFFFFF"), new Color("#1E1611"))
  }
  boton("Agregar", 50, "agregar", 10)
  boton("🏥", 24, "vet", 11)
  ponerCepillo(botones, cepillada)

  const filas = cuerpo.addStack()
  filas.layoutVertically()
  filas.spacing = 3
  if (items.length === 0) {
    ponerTexto(filas, "Nada que recordar todavía", Font.semiboldSystemFont(13), "texto")
    ponerTexto(filas, "Toca Agregar para partir", Font.systemFont(12), "suave")
  }
  // Con el widget mediano lleno, las filas se aprietan para que quepan los snacks
  const alto = familia !== "large" && items.length >= max ? 3 : 5
  items.slice(0, max).forEach(g => ponerFila(filas, g, alto))
  ponerSnacks(filas, snacks, alto === 3 ? 1 : 3)
  return w
}

function armarVeterinarias() {
  const w = new ListWidget()
  ponerFondo(w)
  w.setPadding(12, 14, 12, 14)
  w.refreshAfterDate = new Date(cierreVista() || Date.now())
  const boton = (fila, texto, fondo, letra) => {
    const b = fila.addStack()
    b.centerAlignContent()
    b.setPadding(9, 6, 9, 6)
    b.cornerRadius = 12
    b.backgroundColor = color(fondo)
    b.addSpacer()
    const t = b.addText(texto)
    t.font = Font.boldSystemFont(13)
    t.lineLimit = 1
    t.minimumScaleFactor = 0.7
    t.textColor = letra
    b.addSpacer()
    return b
  }
  const contraste = Color.dynamic(new Color("#FFFFFF"), new Color("#1E1611"))
  const cabeza = w.addStack()
  cabeza.centerAlignContent()
  cabeza.spacing = 8
  ponerFoto(cabeza, 34)
  const textos = cabeza.addStack()
  textos.layoutVertically()
  ponerTexto(textos, "Veterinarias cerca de ti", Font.boldSystemFont(15), "texto")
  ponerTexto(textos, "Llama antes de ir", Font.systemFont(11), "suave")
  cabeza.addSpacer()
  w.addSpacer(10)
  const fila = w.addStack()
  fila.spacing = 8
  boton(fila, "📍 Más cercanas", "acento", contraste).url = urlMapa(VET_CERCA)
  boton(fila, "🚨 Urgencia 24 h", "alerta", contraste).url = urlMapa(VET_URGENCIA)
  w.addSpacer(8)
  const pie = w.addStack()
  boton(pie, "Volver", "boton", color("texto")).setAction("Volver", { id: "volver" })
  return w
}

function widgetError(e) {
  const w = new ListWidget()
  ponerFondo(w)
  ponerTexto(w, "🐶 Algo falló", Font.boldSystemFont(14), "texto")
  const t = ponerTexto(w, String(e.message || e), Font.systemFont(12), "suave")
  t.lineLimit = 4
  return w
}

// ---------- Ventanas ----------

async function avisar(titulo, texto) {
  const a = new Alert()
  a.title = titulo
  a.message = texto || ""
  a.addAction("OK")
  await a.presentAlert()
}

// Devuelve el valor elegido o null si se cancela
async function elegir(titulo, texto, opciones) {
  const a = new Alert()
  a.title = titulo
  if (texto) a.message = texto
  for (const o of opciones) {
    if (o.peligro) a.addDestructiveAction(o.t)
    else a.addAction(o.t)
  }
  a.addCancelAction("Cancelar")
  const i = await a.presentSheet()
  return i < 0 ? null : opciones[i].v
}

async function escribir(titulo, texto, ejemplo, valor) {
  const a = new Alert()
  a.title = titulo
  if (texto) a.message = texto
  a.addTextField(ejemplo, valor || "")
  a.addAction("Guardar")
  a.addCancelAction("Cancelar")
  return (await a.presentAlert()) < 0 ? null : a.textFieldValue(0).trim()
}

async function elegirFecha(inicial, maxima) {
  const p = new DatePicker()
  p.initialDate = inicial
  if (maxima) p.maximumDate = maxima
  try {
    return await p.pickDate()
  } catch (e) {
    return null
  }
}

async function elegirHora(actual) {
  const p = new DatePicker()
  p.initialDate = horaEnDia(medianoche(new Date()), actual || "08:00")
  try {
    return hhmm(await p.pickTime())
  } catch (e) {
    return null
  }
}

async function pedirNombrePersona() {
  const n = await escribir("Tu nombre", "Así se sabrá quién le dio.", "Nombre", ajuste("moka-nombre"))
  if (n) Keychain.set("moka-nombre", n)
}

async function quienSoy() {
  if (!ajuste("moka-nombre")) await pedirNombrePersona()
  return ajuste("moka-nombre") || "alguien"
}

// ---------- Formulario ----------

async function pedirFrecuencia() {
  const v = await elegir("¿Cada cuánto?", "Usa lo que indicó el veterinario.", [
    { t: "Cada mes", v: [1, "mes"] },
    { t: "Cada 3 meses", v: [3, "mes"] },
    { t: "Cada 6 meses", v: [6, "mes"] },
    { t: "Cada año", v: [1, "ano"] },
    { t: "Otra frecuencia", v: "otra" },
    { t: "Una sola vez", v: [0, "dia"] }
  ])
  if (v !== "otra") return v
  const unidad = await elegir("¿En qué unidad?", "", [
    { t: "Días", v: "dia" },
    { t: "Meses", v: "mes" },
    { t: "Años", v: "ano" }
  ])
  if (!unidad) return null
  const n = await escribir("¿Cada cuántos?", "Solo el número.", "Ej: 21", "")
  if (n === null) return null
  if (!/^[1-9][0-9]{0,3}$/.test(n)) {
    await avisar("Número no válido", "Escribe un número entero mayor que cero.")
    return null
  }
  return [Number(n), unidad]
}

async function pedirPrevios() {
  return await elegir("¿Cuándo avisarte antes?", "El mismo día siempre avisa.", [
    { t: "7 días y 1 día antes", v: [7, 1] },
    { t: "3 días y 1 día antes", v: [3, 1] },
    { t: "1 día antes", v: [1] },
    { t: "Solo el mismo día", v: [] }
  ])
}

async function pedirInsistir() {
  return await elegir("Si te atrasas, ¿cada cuánto insistir?", "", [
    { t: "Todos los días", v: 1 },
    { t: "Cada 3 días", v: 3 },
    { t: "Cada semana", v: 7 },
    { t: "No insistir", v: 0 }
  ])
}

async function agregar(lista) {
  const tipo = await elegir("¿Qué quieres recordar?", "", Object.keys(TIPOS).map(k => ({
    t: TIPOS[k].icono + " " + TIPOS[k].nombre, v: k
  })))
  if (!tipo) return
  const ejemplos = { comida: "Ej: Desayuno", pastilla: "Ej: Antiparasitario", vacuna: "Ej: Antirrábica", otro: "Ej: Baño" }
  const nombre = await escribir("Nombre", "", ejemplos[tipo], "")
  if (nombre === null) return
  if (!nombre) return await avisar("Falta el nombre", "No se guardó nada.")

  const ahora = new Date()
  const cfg = { id: UUID.string(), tipo: tipo, cada: 1, unidad: "dia" }
  let vence
  if (tipo === "comida") {
    cfg.hora = await elegirHora()
    if (!cfg.hora) return
    vence = horaEnDia(diaMoka(ahora), cfg.hora)
    if (vence <= ahora) vence = siguienteFecha(cfg, ahora)
  } else {
    const frecuencia = await pedirFrecuencia()
    if (!frecuencia) return
    cfg.cada = frecuencia[0]
    cfg.unidad = frecuencia[1]
    let modo = "proxima"
    if (cfg.cada) {
      modo = await elegir("¿Cuándo fue la última vez?", "Con eso se calcula la próxima fecha.", [
        { t: "Hoy", v: "hoy" },
        { t: "Elegir fecha", v: "fecha" },
        { t: "No sé, elegir la próxima", v: "proxima" }
      ])
      if (!modo) return
    }
    const f = modo === "hoy" ? ahora : await elegirFecha(ahora, modo === "fecha" ? ahora : null)
    if (!f) return
    vence = modo === "proxima" ? aLaHoraDeAviso(f) : siguienteFecha(cfg, f)
    cfg.previos = await pedirPrevios()
    if (!cfg.previos) return
    cfg.insistir = await pedirInsistir()
    if (cfg.insistir === null) return
  }
  crearRecordatorio(lista, nombre, cfg, vence)
  await avisar("Guardado 🐾", nombre + "\n" + textoFrecuencia(cfg) + "\nPróxima: " + ddmmaaaa(vence) + " " + hhmm(vence))
}

async function editar(g) {
  const r = g.pendiente
  const cfg = g.cfg
  const esComida = cfg.tipo === "comida"
  const opciones = [{ t: "Nombre", v: "nombre" }]
  if (esComida) {
    opciones.push({ t: "Hora: " + cfg.hora, v: "hora" })
  } else {
    opciones.push({ t: "Frecuencia: " + textoFrecuencia(cfg), v: "frecuencia" })
    opciones.push({ t: "Próxima fecha: " + (r.dueDate ? ddmmaaaa(r.dueDate) : "sin fecha"), v: "fecha" })
    opciones.push({ t: "Avisos previos", v: "previos" })
    opciones.push({ t: "Insistencia si me atraso", v: "insistir" })
  }
  const que = await elegir("Editar " + g.nombre, "", opciones)
  if (!que) return
  if (que === "nombre") {
    const n = await escribir("Nombre", "", "", g.nombre)
    if (!n) return
    r.title = n
  }
  if (que === "hora") {
    const h = await elegirHora(cfg.hora)
    if (!h) return
    cfg.hora = h
    r.dueDate = horaEnDia(diaMoka(r.dueDate), h)
  }
  if (que === "frecuencia") {
    const f = await pedirFrecuencia()
    if (!f) return
    cfg.cada = f[0]
    cfg.unidad = f[1]
    if (cfg.cada && g.ultimo) r.dueDate = siguienteFecha(cfg, fechaHecho(g.ultimo, g.cfgUltimo))
  }
  if (que === "fecha") {
    const f = await elegirFecha(r.dueDate || new Date())
    if (!f) return
    r.dueDateIncludesTime = true
    r.dueDate = aLaHoraDeAviso(f)
  }
  if (que === "previos") {
    const p = await pedirPrevios()
    if (!p) return
    cfg.previos = p
  }
  if (que === "insistir") {
    const i = await pedirInsistir()
    if (i === null) return
    cfg.insistir = i
  }
  escribirCfg(r, cfg)
  r.save()
  await avisar("Cambio guardado", r.title + (r.dueDate ? "\nPróxima: " + ddmmaaaa(r.dueDate) + " " + hhmm(r.dueDate) : ""))
}

// ---------- Acciones ----------

function abrirWhatsApp(nombre, quien, fecha) {
  if (!ajuste("moka-whatsapp")) return false
  Safari.open(urlWhatsApp(nombre, quien, fecha))
  return true
}

async function darComida(lista, id) {
  const g = (await cargar(lista)).find(x => x.id === id)
  if (!g) return await avisar("No lo encontré", "Puede que se haya eliminado.")
  const e = estado(g)
  if (e.clase === "listo") {
    return await avisar("¡Ojo! " + MASCOTA + " ya comió", g.nombre + " " + e.texto)
  }
  if (!g.pendiente) return await avisar("Todavía sincronizando", "Prueba de nuevo en un par de minutos.")
  const quien = await quienSoy()
  const ahora = new Date()
  completar(lista, g, ahora, quien)
  if (!abrirWhatsApp(g.nombre, quien, ahora)) {
    await avisar("Registrado 🐶", g.nombre + " " + hhmm(ahora) + ", " + quien)
  }
}

// Toque en la fila cuando el widget no admite botones (antes de iOS 17)
async function confirmarComida(lista, id) {
  const g = (await cargar(lista)).find(x => x.id === id)
  if (g && estado(g).clase !== "listo") {
    if (!await elegir("¿" + MASCOTA + " ya comió?", g.nombre, [{ t: "Sí, ya comió", v: true }])) return
  }
  await darComida(lista, id)
}

// Botón Avisar del widget: solo abre WhatsApp, nunca registra
async function avisarComida(lista, id) {
  const g = (await leerGrupos(lista)).find(x => x.id === id)
  if (!g || !g.comioHoy) return await avisar("Nada que avisar", "Esa comida no está registrada hoy.")
  const x = g.registro
  if (!abrirWhatsApp(g.nombre, x.por || "alguien", x.fecha)) {
    await avisar("WhatsApp desactivado", "Actívalo en Ajustes para poder avisar.")
  }
}

async function darSnack(lista) {
  await sumarSnack(lista)
  await avisar("Snack sumado 🦴", "Snacks de hoy: " + await contarSnacks(lista))
}

async function cambiarCepillado(lista) {
  const listo = !await estaCepillada(lista)
  await ponerCepillado(lista, listo)
  await avisar(listo ? "Cepillado marcado 🪮" : "Cepillado desmarcado", listo ? "Se reinicia a las 4 AM." : "Hoy vuelve a quedar pendiente.")
}

async function marcarCuidado(lista, g) {
  const ahora = new Date()
  const cuando = await elegir("¿Cuándo se hizo?", g.nombre, [
    { t: "Hoy", v: "hoy" },
    { t: "Otro día", v: "otro" }
  ])
  if (!cuando) return
  const f = cuando === "hoy" ? ahora : await elegirFecha(ahora, ahora)
  if (!f) return
  completar(lista, g, f, await quienSoy())
  const proxima = g.cfg.cada ? "Próxima: " + ddmmaaaa(siguienteFecha(g.cfg, f)) : ""
  await avisar("Registrado 🐾", g.nombre + "\n" + proxima)
}

// Google Maps usa la ubicación actual del iPhone
async function buscarVeterinaria() {
  const busqueda = await elegir("🏥 Veterinarias cerca de ti", "Se abre Google Maps. Llama antes de ir para confirmar que atiendan.", [
    { t: "Ver las más cercanas", v: VET_CERCA },
    { t: "Urgencia 24 horas", v: VET_URGENCIA }
  ])
  if (!busqueda) return
  Safari.open(urlMapa(busqueda))
}

async function menuItem(lista, id) {
  const g = (await cargar(lista)).find(x => x.id === id)
  if (!g) return await avisar("No lo encontré", "Puede que se haya eliminado.")
  const e = estado(g)
  const opciones = []
  const comidaLista = g.cfg.tipo === "comida" && e.clase === "listo"
  if (g.pendiente && !comidaLista) opciones.push({ t: "Marcar como hecho", v: "hecho" })
  // Lo que aún no termina de sincronizar no se puede deshacer desde aquí
  const completo = g.cfg.tipo !== "comida" || (g.ultimo && g.registro &&
    +diaMoka(fechaHecho(g.ultimo, g.cfgUltimo)) === +diaMoka(g.registro.fecha))
  if (completo && g.ultimo && !g.cfgUltimo.baja && new Date() - g.ultimo.completionDate < 2 * 86400000) {
    opciones.push({ t: "Deshacer el último registro", v: "deshacer" })
  }
  if (g.pendiente) {
    opciones.push({ t: "Editar", v: "editar" })
    opciones.push({ t: "Eliminar", v: "eliminar", peligro: true })
  }
  const detalle = textoFrecuencia(g.cfg) + "\n" + e.texto
  const que = await elegir(TIPOS[g.cfg.tipo].icono + " " + g.nombre, detalle, opciones)
  if (que === "hecho") {
    if (g.cfg.tipo === "comida") await darComida(lista, id)
    else await marcarCuidado(lista, g)
  }
  if (que === "deshacer") {
    deshacer(g)
    await avisar("Listo", g.nombre + " volvió a quedar pendiente.")
  }
  if (que === "editar") await editar(g)
  if (que === "eliminar") {
    const seguro = await elegir("¿Eliminar " + g.nombre + "?", "Dejará de avisar para todos. El historial se conserva.", [
      { t: "Sí, eliminar", v: true, peligro: true }
    ])
    if (!seguro) return
    g.pendientes.filter(r => r !== g.pendiente).forEach(r => r.remove())
    escribirCfg(g.pendiente, Object.assign({}, g.cfg, { baja: true }))
    g.pendiente.isCompleted = true
    g.pendiente.save()
  }
}

async function guardarFoto() {
  let img
  try {
    img = await Photos.fromLibrary()
  } catch (e) {
    return
  }
  if (!img) return
  // Recorte cuadrado y chico para no exceder la memoria del widget
  const lado = 240
  const escala = lado / Math.min(img.size.width, img.size.height)
  const ancho = img.size.width * escala
  const alto = img.size.height * escala
  const d = new DrawContext()
  d.size = new Size(lado, lado)
  d.respectScreenScale = false
  d.drawImageInRect(img, new Rect((lado - ancho) / 2, (lado - alto) / 2, ancho, alto))
  FileManager.local().writeImage(rutaFoto(), d.getImage())
  await avisar("Foto guardada 🐶", "Aparecerá cuando se actualice el widget.")
}

async function ajustes() {
  const numero = ajuste("moka-whatsapp")
  const que = await elegir("Ajustes de este iPhone", "", [
    { t: "Foto de " + MASCOTA, v: "foto" },
    { t: "Mi nombre: " + (ajuste("moka-nombre") || "sin definir"), v: "nombre" },
    { t: "WhatsApp: " + (numero ? "+" + numero : "desactivado"), v: "whatsapp" }
  ])
  if (que === "foto") await guardarFoto()
  if (que === "nombre") await pedirNombrePersona()
  if (que === "whatsapp") {
    const n = await escribir("¿A quién avisar?", "Número con código de país. Déjalo vacío para desactivar WhatsApp y registrar sin salir del widget.", "56912345678", numero)
    if (n === null) return
    let limpio = n.replace(/[^0-9]/g, "")
    if (limpio.length === 9 && limpio.startsWith("9")) limpio = "56" + limpio
    if (!limpio) {
      if (numero) Keychain.remove("moka-whatsapp")
      return await avisar("WhatsApp desactivado")
    }
    if (limpio.length < 10 || limpio.length > 15) return await avisar("Número no válido", "Revisa que incluya el código de país.")
    Keychain.set("moka-whatsapp", limpio)
    await avisar("WhatsApp activado", "+" + limpio)
  }
}

async function menu(lista) {
  const items = visibles(await cargar(lista))
  const opciones = items.map(g => ({
    t: TIPOS[g.cfg.tipo].icono + " " + g.nombre + ": " + g.estado.texto, v: g.id
  }))
  opciones.push({ t: "🦴 Sumar un snack (hoy: " + await contarSnacks(lista) + ")", v: "+snack" })
  opciones.push({ t: await estaCepillada(lista) ? "🪮 Desmarcar cepillado de hoy" : "🪮 Marcar cepillado de hoy", v: "+cepillo" })
  opciones.push({ t: "➕ Agregar", v: "+agregar" })
  opciones.push({ t: "🏥 Veterinarias cerca", v: "+vet" })
  opciones.push({ t: "⚙️ Ajustes", v: "+ajustes" })
  opciones.push({ t: "👀 Ver el widget", v: "+ver" })
  const que = await elegir("🐶 " + MASCOTA, resumen(items), opciones)
  if (!que) return
  if (que === "+snack") await darSnack(lista)
  else if (que === "+cepillo") await cambiarCepillado(lista)
  else if (que === "+agregar") await agregar(lista)
  else if (que === "+vet") await buscarVeterinaria()
  else if (que === "+ajustes") await ajustes()
  else if (que === "+ver") await armarWidget(await cargar(lista), "medium", await contarSnacks(lista), await estaCepillada(lista)).presentMedium()
  else await menuItem(lista, que)
}

// ---------- Inicio ----------

async function enWidget() {
  const accion = args.widgetAction
  if (accion && accion.id === "vet") cambiarVista(true)
  if (accion && accion.id === "volver") cambiarVista(false)
  if (config.widgetFamily !== "small" && cierreVista()) return armarVeterinarias()
  const lista = await buscarLista()
  let grupos = await cargar(lista)
  const toque = accion ? String(accion.id) : ""
  if (toque.startsWith("snack:") && toqueNuevo(toque)) await sumarSnack(lista)
  if (toque.startsWith("cepillo:")) await ponerCepillado(lista, toque === "cepillo:si")
  if (toque === "no") pedirConfirmar(null)
  if (toque.startsWith("dar:")) pedirConfirmar(toque.slice(4))
  if (toque.startsWith("si:")) {
    const id = toque.slice(3)
    const espera = porConfirmar()
    const vigente = espera && espera.id === id
    // Si la pregunta quedó vieja en pantalla, se vuelve a preguntar
    pedirConfirmar(vigente ? null : id)
    const g = vigente && grupos.find(x => x.id === id)
    // Si el otro ya lo registro, no se hace nada y el widget muestra quien fue
    if (g && g.pendiente && estado(g).clase !== "listo" && diaMoka(g.pendiente.dueDate) <= diaMoka(new Date())) {
      completar(lista, g, new Date(), ajuste("moka-nombre") || "alguien")
      grupos = await leerGrupos(lista)
    }
  }
  try {
    await programarAvisos(grupos)
  } catch (e) {
    console.error(e)
  }
  return armarWidget(grupos, config.widgetFamily, await contarSnacks(lista), await estaCepillada(lista))
}

async function enApp() {
  const q = args.queryParameters || {}
  // Va primero para que funcione aunque falle la lista
  if (q.accion === "vet") return await buscarVeterinaria()
  const lista = await buscarLista()
  if (q.accion === "dar") await confirmarComida(lista, q.id)
  else if (q.accion === "avisar") await avisarComida(lista, q.id)
  else if (q.accion === "item") await menuItem(lista, q.id)
  else if (q.accion === "snack") await darSnack(lista)
  else if (q.accion === "cepillo") await cambiarCepillado(lista)
  else if (q.accion === "agregar") await agregar(lista)
  else await menu(lista)
  await programarAvisos(await cargar(lista))
}

if (config.runsInWidget) {
  let w
  try {
    w = await enWidget()
  } catch (e) {
    w = widgetError(e)
  }
  Script.setWidget(w)
} else {
  try {
    await enApp()
  } catch (e) {
    await avisar("Error", String(e.message || e))
  }
}
Script.complete()
