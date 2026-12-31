module.exports = {
  apps: [
    {
      name: 'app.pointregisters.com.br',
      script: 'dist/main.js',
      exec_mode: 'cluster',
      instances: 2,
      autorestart: true,
      max_memory_restart: '450M',
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
}
