// Serves the test page on http://localhost:8642, with the built content.js
// from dist/extension. Only these files are served, nothing else in the repo.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const PORT = 8642;
const FILES = {
    '/': ['dev/test.html', 'text/html'],
    '/test.js': ['dev/test.js', 'text/javascript'],
    '/content.js': ['dist/extension/content.js', 'text/javascript'],
};

createServer(async (req, res) => {
    const file = FILES[new URL(req.url, 'http://localhost').pathname];
    if (!file) {
        res.writeHead(404).end('Not found');
        return;
    }
    try {
        const body = await readFile(file[0]);
        res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(body);
    } catch {
        res.writeHead(503).end(`${file[0]} is missing, is the build running?`);
    }
})
    .on('error', (error) => {
        if (error.code !== 'EADDRINUSE') throw error;
        console.error(`Port ${PORT} is already in use, probably by another test page. Stop that one first (lsof -i :${PORT}).`);
        process.exit(1);
    })
    .listen(PORT, 'localhost', () => console.log(`Meety test page: http://localhost:${PORT}`));
