module.exports = {
  apps: [
    {
      name: 'earthfoam-crm-api',
      cwd: '/var/www/earthfoam-crm/backend',
      script: 'dist/main.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '750M',
      env: {
        NODE_ENV: 'production',
        PORT: 4200,
      },
    },
  ],
};
