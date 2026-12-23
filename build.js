const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');

// Load environment variables
try {
    const dotenv = require('dotenv');
    dotenv.config(); // Load .env
    dotenv.config({ path: '.env.local', override: true }); // Load .env.local (takes precedence)
} catch (e) {
    console.warn('dotenv not found, skipping .env loading. (This is normal during first npm install or if no .env file exists)');
}

const rootDir = __dirname;
const deployOut = path.join(rootDir, 'deploy_out');
const apps = [
    'journal', 'z-image-turbo-sveltekit', 'Fighter-Jet', 'Teleprompter',
    'Tax-Helper', 'Logo-Demo', 'Routine', 'GIF-Maker', 'Forest-Drift',
    'Tidal-Breathing-Exercise', 'Silence-Cutter', 'ALDESCA',
];
const cacheRoot = path.join(rootDir, 'node_modules', '.cache', 'site-apps');
const cacheEnabled = process.env.VERCEL === '1';
const start = Date.now();

/** Env for nested app installs/builds (skip downloads unused by static builds). */
const nestedBuildEnv = {
    ...process.env,
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
    // ONNX's Linux installer otherwise downloads optional CUDA binaries from GitHub.
    ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip',
    HUSKY: '0',
};

// Fingerprint the checkout before npm lifecycle hooks generate files. Vercel
// restores root node_modules between builds and supplies a fresh source tree.
function fingerprint(name) {
    const hash = createHash('sha256');
    function addFile(relative) {
        const file = path.join(rootDir, relative);
        if (!fs.existsSync(file)) return;
        if (fs.statSync(file).isDirectory()) {
            for (const entry of fs.readdirSync(file).sort()) {
                if (['node_modules', '.git', '.svelte-kit'].includes(entry)) continue;
                if (relative === path.join('pages', name) && entry === 'dist') continue;
                addFile(path.join(relative, entry));
            }
        } else {
            const digest = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
            hash.update(JSON.stringify([relative, digest]));
        }
    }
    for (const input of ['build.js', 'vendor', 'package-lock.json', '.npmrc', path.join('pages', name)]) {
        addFile(input);
    }
    if (name === 'Fighter-Jet') addFile('assets/models/Fighter_Jet.glb');
    if (name === 'journal') addFile('assets/js/local-llm.js');

    const env = Object.keys(nestedBuildEnv).sort().filter(key =>
        /^(PUBLIC_|VITE_)/.test(key) ||
        ['CRISPERWHISPER', 'NODE_ENV', 'NODE_OPTIONS', 'VERCEL_ENV', 'VERCEL_TARGET_ENV'].includes(key)
    ).map(key => [key, nestedBuildEnv[key]]);
    hash.update(JSON.stringify([process.version, process.platform, process.arch, npmVersion, env]));
    return hash.digest('hex');
}

const npmVersion = cacheEnabled ? execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim() : '';
function runNpm(cwd, args) {
    return new Promise((resolve, reject) => {
        const child = spawn('npm', args, { cwd, env: nestedBuildEnv, stdio: 'inherit' });
        child.on('error', reject);
        child.on('close', (code, signal) => {
            if (code === 0) resolve();
            else reject(new Error(`${path.basename(cwd)}: npm ${args.join(' ')} failed (${signal || code})`));
        });
    });
}

async function buildApp(name) {
    const started = Date.now();
    const src = path.join(rootDir, 'pages', name);
    const dest = path.join(deployOut, 'pages', name);
    const cacheDir = path.join(cacheRoot, name);
    const archive = cacheEnabled && path.join(cacheDir, fingerprint(name) + '.tar');
    fs.mkdirSync(dest, { recursive: true });
    let restored = false;
    if (archive && fs.existsSync(archive)) {
        try {
            execFileSync('tar', ['-xf', archive, '-C', dest]);
            verifyEntry(name, dest);
            restored = true;
        } catch {
            console.warn(`[${name}] Incomplete cache entry. Rebuilding.`);
            fs.rmSync(dest, { recursive: true });
        }
    }
    if (!restored) {
        console.log(`[${name}] Installing locked dependencies and building`);
        await runNpm(src, ['ci', '--prefer-offline', '--no-audit', '--no-fund']);
        await runNpm(src, ['run', name === 'ALDESCA' ? 'build:site' : 'build']);
        fs.cpSync(path.join(src, 'dist'), dest, { recursive: true });
        if (!['journal', 'z-image-turbo-sveltekit', 'Fighter-Jet', 'ALDESCA'].includes(name)) {
            const icons = ['favicon-dark.svg', 'favicon-light.svg'];
            if (name === 'Tidal-Breathing-Exercise') icons.push('favicon.svg');
            for (const icon of icons) {
                if (fs.existsSync(path.join(src, icon))) fs.copyFileSync(path.join(src, icon), path.join(dest, icon));
            }
        }
        verifyEntry(name, dest);
        if (archive) {
            // Store only the latest successful output, before site-wide env injection.
            fs.rmSync(cacheDir, { recursive: true, force: true });
            fs.mkdirSync(cacheDir, { recursive: true });
            execFileSync('tar', ['-cf', archive + '.tmp', '-C', dest, '.']);
            fs.renameSync(archive + '.tmp', archive);
            // Vercel also snapshots nested node_modules. These freshly installed
            // build tools would bloat that cache and the next npm ci replaces them.
            fs.rmSync(path.join(src, 'node_modules'), { recursive: true, force: true });
        }
    }
    console.log(`[${name}] ${restored ? 'Restored from cache' : 'Built'} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

function verifyEntry(name, dest) {
    const entries = name === 'Routine' ? ['index.html', '200.html'] : ['index.html'];
    for (const entry of entries) fs.accessSync(path.join(dest, entry));
}

// 1. Clean Start
console.log('Cleaning deploy_out...');
if (fs.existsSync(deployOut)) {
    fs.rmSync(deployOut, { recursive: true, force: true });
}
fs.mkdirSync(deployOut, { recursive: true });

// Prevent `npx serve deploy_out` from treating the output as gitignored
// (repo .gitignore contains `deploy_out/`, which makes serve return 404 for everything).
fs.writeFileSync(
    path.join(deployOut, '.gitignore'),
    '# Preview build — do not ignore served files\n!*\n',
);

// 2. Copy Everything (The Global Site)
console.log('Copying global site...');
const excluded = new Set([
    '.git', 'deploy_out', 'package.json', 'package-lock.json', 'build.js',
    '.gitignore', 'api', 'vercel.json', 'vendor', '.vercel', 'secrets', 'tests',
    ...apps.map(name => path.join('pages', name)), path.join('pages', 'Logo Demo'),
]);
for (const item of fs.readdirSync(rootDir)) {
    fs.cpSync(path.join(rootDir, item), path.join(deployOut, item), {
        recursive: true,
        mode: fs.constants.COPYFILE_FICLONE,
        filter(file) {
            const base = path.basename(file);
            return !excluded.has(path.relative(rootDir, file)) &&
                !['node_modules', 'secrets', '.svelte-kit', '.DS_Store'].includes(base) &&
                !file.includes('.env');
        },
    });
}

function processDirectory(dir) {
    const files = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of files) {
        const file = entry.name;
        const fullPath = path.join(dir, file);
        if (entry.isDirectory()) {
            processDirectory(fullPath);
        } else if (file.endsWith('.js') || file.endsWith('.html') || file.endsWith('.css')) {
            injectEnvVars(fullPath);
        }
    }
}

function injectEnvVars(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    let hasChanged = false;

    // When To Hang — Supabase placeholders (publishable key or legacy anon)
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey =
        process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;

    if (supabaseUrl && content.includes('__SUPABASE_URL__')) {
        content = content.replace(/url: '__SUPABASE_URL__'/, `url: ${JSON.stringify(supabaseUrl)}`);
        hasChanged = true;
        console.log(`  [${path.basename(filePath)}] Injected SUPABASE_URL`);
    }
    if (supabaseKey && content.includes('__SUPABASE_ANON_KEY__')) {
        content = content.replace(/anonKey: '__SUPABASE_ANON_KEY__'/, `anonKey: ${JSON.stringify(supabaseKey)}`);
        hasChanged = true;
        console.log(`  [${path.basename(filePath)}] Injected Supabase client key`);
    }

    // Pattern: process.env.VARIABLE_NAME
    // We also support "process.env.VARIABLE_NAME" or 'process.env.VARIABLE_NAME'
    const envRegex = /process\.env\.([A-Z0-9_]+)/g;
    
    content = content.replace(envRegex, (match, varName) => {
        const value = process.env[varName];
        if (value !== undefined) {
            hasChanged = true;
            console.log(`  [${path.basename(filePath)}] Replacing ${match} with value from environment`);
            // We wrap it in quotes if it's being used in JS, but wait... 
            // The source code already has it like: apiKey: process.env.VAR
            // So if we replace it with "VALUE", it becomes apiKey: "VALUE", which is correct.
            return JSON.stringify(value);
        } else {
            // Only warn if it starts with a prefix we expect to be public
            if (varName.startsWith('PUBLIC_') || varName.includes('FIREBASE') || varName.includes('API_KEY') || varName.includes('SUPABASE')) {
                console.warn(`  [${path.basename(filePath)}] WARNING: Variable ${varName} not found in environment!`);
            }
            return match; // Keep as is
        }
    });

    if (hasChanged) {
        fs.writeFileSync(filePath, content);
    }
}

async function main() {
    // Limit simultaneous installs and memory-heavy bundlers on smaller builders.
    const pending = [...apps];
    async function worker() {
        while (pending.length) {
            try {
                await buildApp(pending.shift());
            } catch (error) {
                pending.length = 0;
                throw error;
            }
        }
    }
    await Promise.all([worker(), worker()]);
    console.log('Injecting environment variables into static files...');
    processDirectory(deployOut);

    // Local `npx serve deploy_out` reads serve.json from the output root.
    // Keep SPA rewrites (do not overwrite with cleanUrls-only).
    const rootServeJson = path.join(rootDir, 'serve.json');
    if (fs.existsSync(rootServeJson)) {
        fs.copyFileSync(rootServeJson, path.join(deployOut, 'serve.json'));
    } else {
        fs.writeFileSync(
            path.join(deployOut, 'serve.json'),
            JSON.stringify({ cleanUrls: true }, null, 2)
        );
    }
    console.log(`Build complete in ${((Date.now() - start) / 1000).toFixed(1)}s. Result is in deploy_out`);
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
