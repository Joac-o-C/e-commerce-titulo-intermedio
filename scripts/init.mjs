/**
 * Prepara y levanta el proyecto completo. Se usa desde la raíz del repo:
 *
 *   Linux:    ./init.sh
 *   Windows:  init.bat   (o doble clic)
 *
 * Sirve para la primera vez y para el día a día: crea los .env que falten,
 * levanta los contenedores, instala dependencias si hace falta, corre las
 * migraciones y el seed, y deja back y front corriendo. Ctrl+C corta los
 * dos; los contenedores quedan levantados (`docker compose stop` los para).
 *
 * ============================ TROUBLESHOOTING ============================
 *
 * 1. "node: command not found" / "no se reconoce como un comando"
 *    Falta Node.js, o es muy viejo. Instalar la versión 24 (la del CI) desde
 *    https://nodejs.org, abrir una terminal nueva y revisar con `node -v`.
 *
 * 2. "./init.sh: Permission denied"
 *    El archivo perdió el permiso de ejecución:
 *      chmod +x init.sh
 *
 * 3. Falla el paso "Docker disponible"
 *    - No está instalado: https://docs.docker.com/get-docker/
 *    - Está apagado. Linux: sudo systemctl start docker
 *                    Windows: abrir Docker Desktop y esperar que arranque.
 *    - "permission denied ... docker.sock" (Linux): el usuario no está en el
 *      grupo docker. Correr esto y volver a iniciar sesión:
 *        sudo usermod -aG docker $USER
 *
 * 4. Puerto ocupado ("port is already allocated" / "address already in use")
 *    Back 3000, front 5173, Postgres 5432, Adminer 8080, Mailpit 1025 y 8025.
 *    Suele ser otra terminal con el proyecto abierto, o un Postgres
 *    instalado en la máquina. Para ver qué proceso lo usa (ej. 3000):
 *      Linux:    ss -ltnp | grep :3000
 *      Windows:  netstat -ano | findstr :3000   (la última columna es el PID)
 *    Cerrar ese programa y volver a correr init.
 *
 * 5. Falla el paso "Contenedores" y no es por un puerto
 *    Ver qué contenedor no levantó y por qué:
 *      docker compose ps
 *      docker compose logs postgres
 *
 * 6. Falla el paso "Dependencias", o faltan módulos al arrancar
 *    Cortar back y front, borrar node_modules del proyecto que falla
 *    (backend o frontend) y volver a correr init:
 *      Linux:    rm -rf backend/node_modules
 *      Windows:  rmdir /s /q backend\node_modules
 *
 * 7. Falla el paso "Migraciones" (ECONNREFUSED, "password authentication
 *    failed", "database does not exist")
 *    Los DATABASE_* de backend/.env tienen que coincidir con los de
 *    docker-compose.yml. Comparar con backend/envExample.
 *
 * 8. El back corta con "Config validation error"
 *    Falta una variable en backend/.env o es inválida (el mensaje dice
 *    cuál). Pasa al traer cambios que agregan variables: init no modifica un
 *    .env existente, hay que copiarla a mano desde backend/envExample.
 *
 * 9. Falla el paso "Seed" por la contraseña
 *    SEED_ADMIN_PASSWORD en backend/.env necesita 8 caracteres o más, una
 *    mayúscula y un número. Si se deja vacía, init la vuelve a pedir.
 *
 * 10. No se puede entrar como admin
 *    El seed no modifica un admin que ya existe: cambiar la contraseña en el
 *    .env no cambia la de la base. Usar "recuperar contraseña" (el correo
 *    llega a http://localhost:8025) o poner otro SEED_ADMIN_EMAIL.
 *
 * 11. Nada funciona: empezar de cero
 *    OJO: esto BORRA TODA la base local (usuarios, pedidos, productos).
 *      docker compose down -v
 *    Después volver a correr init.
 * =========================================================================
 */
import { spawn, spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import util from 'node:util';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BACK = join(ROOT, 'backend');
const FRONT = join(ROOT, 'frontend');
const BACK_ENV = join(BACK, '.env');
const FRONT_PORT = 5173; // server.port de frontend/vite.config.ts
const IS_WINDOWS = process.platform === 'win32';

// Misma política que backend/src/modules/auth/dto/password-policy.ts.
const PASSWORD_POLICY_REGEX = /^(?=.*[A-Z])(?=.*\d).{8,}$/;

/** Error esperable: se muestra sin stack y apunta al troubleshooting. */
class InitError extends Error {
  constructor(message, help) {
    super(message);
    this.help = help;
  }
}

function step(name) {
  console.log(`\n==> ${name}`);
}

/** Corre un comando mostrando su salida. Usa shell porque en Windows npm es npm.cmd. */
function run(command, cwd, failure, help) {
  const { status } = spawnSync(command, { cwd, stdio: 'inherit', shell: true });
  if (status !== 0) throw new InitError(failure, help);
}

function checkRequirements() {
  step('Docker disponible');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && minor < 12)) {
    throw new InitError(`Node ${process.versions.node} es muy viejo, instalar la versión 24`, 1);
  }
  if (major < 24) {
    console.warn(`Aviso: Node ${process.versions.node}. El proyecto se prueba con la versión 24.`);
  }
  run('docker compose version', ROOT, 'No se encontró Docker Compose', 3);
  const info = spawnSync('docker info', { shell: true, encoding: 'utf8' });
  if (info.status !== 0) {
    throw new InitError(`Docker está instalado pero no responde\n${info.stderr.trim()}`, 3);
  }
}

function createEnvFiles() {
  step('Archivos .env');
  for (const [name, dir] of [['backend', BACK], ['frontend', FRONT]]) {
    const target = join(dir, '.env');
    if (existsSync(target)) {
      console.log(`${name}/.env: ya existía, no se modifica`);
    } else {
      copyFileSync(join(dir, 'envExample'), target, constants.COPYFILE_EXCL);
      console.log(`${name}/.env: creado desde envExample`);
    }
  }
}

function readBackEnv() {
  return util.parseEnv(readFileSync(BACK_ENV, 'utf8'));
}

function isListening(port, host) {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/** Si 5173 está ocupado Vite pasa a otro puerto y CORS rechaza al front: mejor cortar antes. */
async function checkPorts(backPort) {
  step('Puertos libres');
  for (const [name, port] of [['back', backPort], ['front', FRONT_PORT]]) {
    // Vite puede escuchar sólo en IPv6.
    const used = await Promise.all([isListening(port, '127.0.0.1'), isListening(port, '::1')]);
    if (used.includes(true)) throw new InitError(`El puerto ${port} (${name}) está ocupado`, 4);
    console.log(`${port} (${name}): libre`);
  }
}

function installDependencies() {
  step('Dependencias');
  for (const [name, dir] of [['backend', BACK], ['frontend', FRONT]]) {
    // npm escribe este archivo al terminar de instalar.
    const installed = join(dir, 'node_modules', '.package-lock.json');
    const lock = join(dir, 'package-lock.json');
    if (existsSync(installed) && statSync(installed).mtimeMs >= statSync(lock).mtimeMs) {
      console.log(`${name}: al día`);
      continue;
    }
    console.log(`${name}: instalando...`);
    run('npm ci', dir, `Falló la instalación de dependencias de ${name}`, 6);
  }
}

/** Devuelve la contraseña elegida, o null si se saltea. */
async function askAdminPassword() {
  if (!process.stdin.isTTY) return null;
  console.log('Falta SEED_ADMIN_PASSWORD, la contraseña del admin de demo.');
  console.log('Necesita 8 caracteres o más, una mayúscula y un número. Se guarda en backend/.env.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Con readline activo, Ctrl+C no llega como señal al proceso.
  rl.on('SIGINT', () => process.exit(130));
  try {
    for (;;) {
      const password = (await rl.question('Contraseña (Enter para saltear el seed): ')).trim();
      if (!password) return null;
      if (!PASSWORD_POLICY_REGEX.test(password)) {
        console.log('No cumple la política, probá con otra.');
      } else if (password.includes("'")) {
        console.log('No puede tener comillas simples, probá con otra.');
      } else {
        return password;
      }
    }
  } finally {
    rl.close();
  }
}

function saveAdminPassword(password) {
  const content = readFileSync(BACK_ENV, 'utf8');
  // Entre comillas para que un # o un espacio no corten el valor.
  const line = `SEED_ADMIN_PASSWORD='${password}'`;
  const existing = /^[ \t]*SEED_ADMIN_PASSWORD[ \t]*=.*$/m;
  // Reemplazo con función: un $ en la contraseña se toma literal.
  const updated = existing.test(content)
    ? content.replace(existing, () => line)
    : `${content.replace(/\n?$/, '\n')}${line}\n`;
  writeFileSync(BACK_ENV, updated);
}

async function seed() {
  step('Seed');
  if (!readBackEnv().SEED_ADMIN_PASSWORD) {
    const password = await askAdminPassword();
    if (!password) {
      console.log('Seed salteado: no se cargan el admin ni el catálogo de demo.');
      return;
    }
    saveAdminPassword(password);
  }
  run('npm run seed', BACK, 'Falló el seed', 9);
}

/** Reenvía la salida línea por línea para no mezclar la de los dos procesos. */
function prefixOutput(stream, prefix) {
  createInterface({ input: stream }).on('line', (line) => console.log(`${prefix} ${line}`));
}

function killTree(child, signal) {
  if (IS_WINDOWS) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, signal); // pid negativo: todo el grupo
  } catch {
    // El grupo ya terminó.
  }
}

function startServers(backPort) {
  step('Arrancando back y front (Ctrl+C para cortar)');
  console.log(`Frontend: http://localhost:${FRONT_PORT}`);
  console.log(`API:      http://localhost:${backPort}`);
  console.log('Adminer:  http://localhost:8080');
  console.log('Mailpit:  http://localhost:8025\n');

  const children = [];
  let stopping = false;
  const stop = (exitCode) => {
    if (stopping) return;
    stopping = true;
    console.log('\nCortando back y front...');
    for (const child of children) killTree(child, 'SIGTERM');
    setTimeout(() => {
      for (const child of children) killTree(child, 'SIGKILL');
      process.exit(exitCode);
    }, 2000);
  };
  // Los hijos tienen su propio grupo, así que estas señales no les llegan solas.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));

  for (const [name, command, cwd] of [
    ['back', 'npm run start:dev', BACK],
    ['front', 'npm run dev', FRONT],
  ]) {
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: !IS_WINDOWS,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    prefixOutput(child.stdout, `[${name}]`);
    prefixOutput(child.stderr, `[${name}]`);
    child.on('exit', (code) => {
      if (stopping) return;
      console.error(`\n[${name}] terminó solo (código ${code}). Ver TROUBLESHOOTING en scripts/init.mjs.`);
      stop(1);
    });
  }
}

try {
  checkRequirements();
  createEnvFiles();
  const backPort = Number(process.env.PORT || readBackEnv().PORT || 3000);
  await checkPorts(backPort);
  step('Contenedores');
  run('docker compose up -d --wait', ROOT, 'No se pudieron levantar los contenedores', '4 y 5');
  installDependencies();
  step('Migraciones');
  run('npm run migration:run', BACK, 'Fallaron las migraciones', 7);
  await seed();
  startServers(backPort);
} catch (err) {
  if (!(err instanceof InitError)) throw err;
  console.error(`\nERROR: ${err.message}`);
  console.error(`Cómo resolverlo: TROUBLESHOOTING en scripts/init.mjs, punto ${err.help}.`);
  process.exitCode = 1;
}
