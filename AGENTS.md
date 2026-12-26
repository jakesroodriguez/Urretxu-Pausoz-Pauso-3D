# Reglas del Proyecto — Urretxu 3D Web Walkthrough

## Regla Obligatoria de Despliegue en Vercel

Siempre que se realice o solicite un despliegue de esta aplicación web:

1. **Usar siempre el enlace público único de Producción:** Desplegar siempre desde la rama `main` (`git push origin main` / `vercel --prod`) para actualizar el enlace público único:
   - **URL pública única:** `https://urretxu-pausoz-pauso-3d.vercel.app`
   - **Proyecto Vercel:** `urretxu-pausoz-pauso-3d` (`scope`: `jakessrodriguezz-6382s-projects`)
2. **Acceso público abierto:** Mantener `ssoProtection` en `null` (sin login de Vercel) y evitar crear ramas *preview* ni enlaces duplicados. Después de desplegar a `main`, eliminar cualquier despliegue obsoleto previo para mantener limpio el panel de Vercel con un único enlace público activo.
3. **Verificación obligatoria antes de publicar:** Ejecutar `npm run build` y comprobar carga rápida, `0` errores de consola/red y rendimiento `>= 60 FPS` en escritorio y móvil antes de hacer push a `main`.
