import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
	plugins: [react()],
	define: { __REGION__: JSON.stringify('eu-west') },
	server: { port: 5199, strictPort: true },
})
