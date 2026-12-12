// Run a diagnostic against the same TypeScript modules used by Vite and the workers.
module.exports = async function withSimulator(check) {
    const { createServer } = await import('vite');
    const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
    try {
        await check(path => server.ssrLoadModule('/src/' + path + '.ts'));
    } finally {
        await server.close();
    }
};
