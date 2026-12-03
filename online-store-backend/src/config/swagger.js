const options = {
  info: {
    version: '1.0.0',
    title: 'Online Store API',
    description: 'Tài liệu API cho dự án Online Store (Laptop & Gear)',
    contact: {
      name: 'API Support',
    },
  },
  servers: [
    {
      url: process.env.BACKEND_URL || 'http://localhost:5000',
      description: 'Development server',
    },
  ],
  security: {
    bearerAuth: {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    },
  },
  baseDir: __dirname,
  filesPattern: ['../routes/*.js', '../models/*.js'],
  swaggerUIPath: '/api-docs',
  exposeSwaggerUI: true,
  apiDocsPath: '/v3/api-docs',
  notRequiredAsNullable: false,
};

module.exports = options;
