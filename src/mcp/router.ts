import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { Request, Response, Router } from 'express';
import { Pool } from 'pg';
import { findUserByMcpToken, toSafeUser } from '../db/users.js';
import { createProposalPingMcpServer } from './server.js';

function sendJsonRpcError(
  res: Response,
  status: number,
  code: number,
  message: string
): void {
  if (res.headersSent) return;
  res.status(status).json({
    jsonrpc: '2.0',
    error: { code, message },
    id: null,
  });
}

function setMcpCorsHeaders(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Authorization, Mcp-Session-Id, Last-Event-ID'
  );
}

export function createMcpRouter(pool: Pool, baseUrl: string): Router {
  const router = express.Router();

  router.use('/:token', (req: Request, res: Response, next) => {
    setMcpCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.post('/:token', async (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    try {
      const user = await findUserByMcpToken(pool, token);
      if (!user) {
        sendJsonRpcError(res, 401, -32001, 'Unauthorized: invalid MCP token.');
        return;
      }

      const server = createProposalPingMcpServer(pool, toSafeUser(user), baseUrl);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      res.on('close', () => {
        transport.close().catch(() => undefined);
        server.close().catch(() => undefined);
      });

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcp] Error handling POST request:', err);
      sendJsonRpcError(res, 500, -32603, 'Internal server error.');
    }
  });

  const handleUnsupportedMethod = async (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    try {
      const user = await findUserByMcpToken(pool, token);
      if (!user) {
        sendJsonRpcError(res, 401, -32001, 'Unauthorized: invalid MCP token.');
        return;
      }
      res.setHeader('Allow', 'POST');
      sendJsonRpcError(
        res,
        405,
        -32000,
        `Method ${req.method} not allowed. This MCP server runs in stateless mode; use POST.`
      );
    } catch (err) {
      console.error('[mcp] Error handling non-POST request:', err);
      sendJsonRpcError(res, 500, -32603, 'Internal server error.');
    }
  };

  router.get('/:token', handleUnsupportedMethod);
  router.delete('/:token', handleUnsupportedMethod);

  return router;
}
