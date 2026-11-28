'use strict';

const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const {
  STACKS,
  REFERENCE_HYPERVISORS,
  getEnvironmentStatus,
  startProvisioningJob,
  destroyVmReal,
} = require('./lib/vmProvisioner');

const PORT = Number(process.env.PORT) || 8080;
const PUBLIC_DIR = path.join(__dirname, 'public');
const GENERATED_DIR = path.join(__dirname, 'generated');
fs.mkdirSync(GENERATED_DIR, { recursive: true });

function computeInitialVmSeq() {
  try {
    const entries = fs.readdirSync(GENERATED_DIR);
    let maxSeq = 0;
    for (const name of entries) {
      const m = /^vm-(\d+)$/.exec(name);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
    return maxSeq + 1;
  } catch {
    return 1;
  }
}

let nextLegacyId = 1046;
let nextVmSeq = computeInitialVmSeq();
let nextSshPort = 2221;
let nextHttpPort = 8091;

const jobs = new Map();

const state = {
  legacyQueue: [
    {
      id: 1041,
      title: 'Criar ponto de rede (Setor Financeiro)',
      category: 'Rede',
      requester: 'Carla Mendes',
      status: 'Em andamento',
      isServer: false,
    },
    {
      id: 1042,
      title: 'Alterar regra de firewall para VPN',
      category: 'Firewall',
      requester: 'Roberto Lima',
      status: 'Na fila',
      isServer: false,
    },
    {
      id: 1043,
      title: 'Computador sem acesso à internet (RH)',
      category: 'Suporte',
      requester: 'Fernanda Alves',
      status: 'Na fila',
      isServer: false,
    },
    {
      id: 1044,
      title: 'Recuperar estação corrompida (Recepção)',
      category: 'Manutenção',
      requester: 'Marcos Souza',
      status: 'Na fila',
      isServer: false,
    },
    {
      id: 1045,
      title: 'Estabilizar link de internet secundário',
      category: 'Infraestrutura',
      requester: 'NOC',
      status: 'Em andamento',
      isServer: false,
    },
  ],
  vms: [],
  destroyedCount: 0,
};

function findFreePort(startPort, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    let port = startPort;
    const tryPort = () => {
      if (port > startPort + 100) {
        return reject(new Error(`Nenhuma porta livre encontrada a partir de ${startPort}`));
      }
      const tester = net.createServer();
      tester.once('error', (err) => {
        if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
          port += 1;
          tryPort();
        } else {
          reject(err);
        }
      });
      tester.once('listening', () => {
        tester.close(() => resolve(port));
      });
      tester.listen(port, host);
    };
    tryPort();
  });
}

function sanitizeHostname(raw) {
  return (
    String(raw || 'srv-web')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'srv-web'
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) reject(new Error('Payload muito grande'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  const clean = urlPath === '/' ? '/index.html' : urlPath;
  const safe = path.normalize(clean).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(PUBLIC_DIR, safe);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
  };
  res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

const envStatus = getEnvironmentStatus();

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsed.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        env: envStatus,
        stacks: STACKS,
        referenceHypervisors: REFERENCE_HYPERVISORS,
        legacyQueue: state.legacyQueue,
        vms: state.vms,
        destroyedCount: state.destroyedCount,
      });
    }

    // Cenário "Antes": abrir chamado manual na fila compartilhada
    if (req.method === 'POST' && pathname === '/api/legacy/ticket') {
      const body = await readJsonBody(req);
      const stack = STACKS[body.stackId] || STACKS.nginx;
      const ticket = {
        id: nextLegacyId++,
        title: `Provisionar servidor ${sanitizeHostname(body.hostname)} (${stack.label})`,
        category: 'Servidor / Dev',
        requester: body.requester || 'Time de Desenvolvimento',
        status: 'Na fila (previsão: 72h / 3 dias)',
        isServer: true,
        payload: {
          hostname: sanitizeHostname(body.hostname),
          stackId: stack.id,
          vcpus: Number(body.vcpus) || 2,
          ramMb: Number(body.ramMb) || 1024,
        },
      };
      state.legacyQueue.push(ticket);
      return sendJson(res, 201, { ticket, position: state.legacyQueue.length });
    }

    // Cenário "Depois": provisionar VM Linux REAL (OpenTofu + KVM + Cloud-init + Ansible)
    if (req.method === 'POST' && pathname === '/api/vms') {
      const body = await readJsonBody(req);
      const hostname = sanitizeHostname(body.hostname || `srv-g2-${nextVmSeq}`);
      const stackId = STACKS[body.stackId] ? body.stackId : 'nginx';
      const vcpus = Math.max(1, Math.min(4, Number(body.vcpus) || 2));
      const ramMb = Math.max(512, Math.min(4096, Number(body.ramMb) || 1024));
      const referenceHypervisor = REFERENCE_HYPERVISORS[body.referenceHypervisor] ? body.referenceHypervisor : 'vsphere';

      const requestId = `vm-${String(nextVmSeq++).padStart(3, '0')}`;
      const sshPort = await findFreePort(nextSshPort);
      nextSshPort = sshPort + 1;
      const httpPort = await findFreePort(nextHttpPort);
      nextHttpPort = httpPort + 1;

      const vmRecord = {
        id: requestId,
        hostname,
        stackId,
        stackLabel: STACKS[stackId].label,
        vcpus,
        ramMb,
        sshPort,
        httpPort,
        referenceHypervisor,
        referenceHypervisorLabel: REFERENCE_HYPERVISORS[referenceHypervisor],
        status: 'PROVISIONANDO',
        elapsedSec: null,
        sshCommand: null,
        httpUrl: null,
        keyFile: null,
        files: null,
        error: null,
        createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };

      state.vms.unshift(vmRecord);

      const job = startProvisioningJob({
        generatedRoot: GENERATED_DIR,
        requestId,
        hostname,
        stackId,
        vcpus,
        ramMb,
        sshPort,
        httpPort,
        referenceHypervisor,
      });

      jobs.set(requestId, job);

      job.emitter.on('done', (result) => {
        if (result.ok) {
          vmRecord.status = 'ONLINE';
          vmRecord.elapsedSec = result.elapsedSec;
          vmRecord.sshCommand = result.sshCommand;
          vmRecord.httpUrl = result.httpUrl;
          vmRecord.keyFile = result.keyFile;
          vmRecord.files = result.files;
        } else {
          vmRecord.status = 'ERRO';
          vmRecord.error = result.error;
        }
      });

      return sendJson(res, 202, { vm: vmRecord });
    }

    // SSE stream de logs reais em tempo real
    if (req.method === 'GET' && pathname.startsWith('/api/jobs/') && pathname.endsWith('/stream')) {
      const id = pathname.split('/')[3];
      const job = jobs.get(id);
      const vmRecord = state.vms.find((v) => v.id === id);

      if (!job || !vmRecord) {
        res.writeHead(404);
        return res.end('Job não encontrado');
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });

      const sendEvent = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      for (const entry of job.logs) {
        sendEvent('log', entry);
      }

      if (vmRecord.status === 'ONLINE' || vmRecord.status === 'ERRO') {
        sendEvent('done', { vm: vmRecord });
        return res.end();
      }

      const onLog = (entry) => sendEvent('log', entry);
      const onDone = () => {
        sendEvent('done', { vm: vmRecord });
        res.end();
      };

      job.emitter.on('log', onLog);
      job.emitter.once('done', onDone);

      req.on('close', () => {
        job.emitter.off('log', onLog);
        job.emitter.off('done', onDone);
      });
      return;
    }

    // Destruir VM real via tofu destroy
    if (req.method === 'DELETE' && pathname.startsWith('/api/vms/')) {
      const id = pathname.replace('/api/vms/', '').trim();
      const idx = state.vms.findIndex((v) => v.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'VM não encontrada' });

      const [vm] = state.vms.splice(idx, 1);
      const result = await destroyVmReal(path.join(GENERATED_DIR, vm.id));
      state.destroyedCount += 1;
      jobs.delete(vm.id);

      return sendJson(res, 200, {
        destroyed: vm.id,
        hostname: vm.hostname,
        elapsedSec: result.elapsedSec,
        output: result.output,
      });
    }

    // Download de arquivos reais (.pem, main.tf, terraform.tfstate, etc.)
    if (req.method === 'GET' && pathname.startsWith('/api/download/')) {
      const parts = pathname.split('/').filter(Boolean);
      if (parts.length !== 4) {
        res.writeHead(400);
        return res.end('Parâmetros inválidos');
      }
      const id = parts[2].replace(/[^a-zA-Z0-9_-]/g, '');
      const filename = path.basename(parts[3]);
      let filePath = path.join(GENERATED_DIR, id, filename);
      if (filename === 'main.tf' || filename === 'terraform.tfstate') {
        filePath = path.join(GENERATED_DIR, id, 'tf-exec', filename);
      } else if (filename === 'cloud-init.yaml') {
        filePath = path.join(GENERATED_DIR, id, 'user-data');
      }

      if (!filePath.startsWith(GENERATED_DIR) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        return res.end('Arquivo não encontrado');
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    if (req.method === 'GET') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405);
    res.end();
  } catch (err) {
    console.error('[ERRO]', err);
    sendJson(res, 500, { error: err.message });
  }
});

findFreePort(PORT, '127.0.0.1').then((boundPort) => {
  server.listen(boundPort, '127.0.0.1', () => {
    console.log(`\n=============================================================`);
    console.log(`  Protótipo Real — Grupo 02 (QEMU + Terraform + Ansible)`);
    console.log(`  Interface Web:  http://127.0.0.1:${boundPort}`);
    console.log(`  Aceleração:     ${envStatus.accelerator.label}`);
    console.log(`  Golden Image:   ${envStatus.baseImageReady ? 'OK (Debian 12 Cloud)' : 'Ausente (rode ./baixar-imagem.sh)'}`);
    console.log(`  Terraform:      ${envStatus.tofu.ok ? envStatus.tofu.version : 'Não encontrado'}`);
    console.log(`  Ansible:        ${envStatus.ansible.ok ? envStatus.ansible.version : 'Não encontrado'}`);
    console.log(`  Ferramenta ISO: ${envStatus.xorriso.ok ? envStatus.xorriso.bin : 'Não encontrada'}`);
    console.log(`=============================================================\n`);
  });
});
