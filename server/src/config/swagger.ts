import swaggerJsdoc from 'swagger-jsdoc';
import { env } from './env';

export const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Meridian English ERP API',
      version: '0.1.0',
      description: 'API quản lý trung tâm tiếng Anh đa chi nhánh (chạy local).',
    },
    servers: [{ url: `http://localhost:${env.PORT}` }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      schemas: {
        AuthUser: {
          type: 'object',
          description: 'Thông tin người dùng công khai. Không bao gồm passwordHash, 2FA secret, backup codes.',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            fullName: { type: 'string', example: 'Quản trị Meridian' },
            branchId: { type: 'string', format: 'uuid', nullable: true },
            roles: { type: 'array', items: { type: 'string' }, example: ['SUPER_ADMIN'] },
            permissions: { type: 'array', items: { type: 'string' }, example: ['rbac.view', 'audit.view'] },
          },
        },
      },
    },
  },
  apis: ['src/modules/**/*.routes.ts', 'src/modules/**/*.ts'],
});
