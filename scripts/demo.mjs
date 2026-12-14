import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../examples/试用网申表.html', import.meta.url));
const server = createServer((request, response) => {
  if (request.method !== 'GET' || !['/', '/apply'].includes(request.url)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
});
server.listen(0, '127.0.0.1', () => console.log(`试用网申表已启动，请在浏览器打开 http://127.0.0.1:${server.address().port}/apply`));
