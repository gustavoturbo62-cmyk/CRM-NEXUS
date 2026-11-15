# Reglas Globales de Arquitectura, Diseño y PWA — Sistema SaaS CRM

Este documento establece las **Reglas Inmutables del Sistema** que aplican a todos los módulos presentes y futuros del CRM SaaS. Cualquier nuevo módulo, pantalla, tabla, formulario o interacción debe cumplir estrictamente estas directrices.

---

## 1. Compilación y Tipado Estricto (TypeScript + Node.js + PostgreSQL)
- **Compilación obligatoria**: Todo código de servidor (`src/server/**/*.ts`) y cliente (`src/client/**/*.ts`) debe compilarse mediante `npm run build` hacia `dist/` antes de su ejecución en producción (`npm start`).
- **Base de Datos PostgreSQL**: Todas las consultas SQL deben usar sintaxis estándar PostgreSQL (`$1, $2`, `JSONB`, `TIMESTAMPTZ`, `SERIAL`). El adaptador soporta tanto un servidor PostgreSQL externo mediante `DATABASE_URL` como motor PostgreSQL persistente embebido en `./data/postgres-db`.

---

## 2. Regla Estricta de Iconografía: CERO Emoticones / Emojis
- **PROHIBIDO el uso de emoticones o emojis como íconos** en cualquier parte del sistema (botones, navegación, pestañas, notificaciones, modales, badges o tablas).
- **Uso exclusivo de Iconos Vectoriales SVG y CSS Mask Tokens**: Todo ícono debe renderizarse mediante vectores SVG limpios (`stroke="currentColor"`, `aria-hidden="true"`, `focusable="false"`) desde el motor centralizado `src/client/icons.ts` o mediante tokens CSS `--icon-*`.

---

## 3. Regla de Diseño Limpio y Layout Sin Cabecera Superior
- **Sidebar Izquierdo Moderno**: La navegación principal vive exclusivamente en el sidebar izquierdo (`aside.app-sidebar`), mostrando únicamente los módulos reales habilitados en el sistema (**Bandeja de Mensajes** y **Configuración**).
- **Card de Perfil en Pie de Sidebar**: En la parte inferior del sidebar siempre se muestra la tarjeta del usuario activo con:
  1. Foto de perfil / Avatar.
  2. Nombre completo y rol activo.
  3. Switcher directo de **Modo Claro / Modo Oscuro** con ícono vectorial SVG.
  4. Botón de **Cerrar sesión** con ícono vectorial SVG.
- **PROHIBIDO usar Cabecera Superior (Top Header Bar)**: Los apartados y módulos principales **no deben llevar barra superior global**. El área de trabajo (`main.app-workspace`) inicia limpia y directamente con el contenido del módulo.

---

## 4. Motor Global de Personalización (Tokens Reactivos en Tiempo Real)
Ningún módulo debe usar colores, fondos, fuentes, tamaños o estilos de tabla hardcodeados. Todo el sistema consume las variables globales inyectadas en `:root` desde la base de datos:
- **Fondos Globales del Sistema (Modo Claro y Modo Oscuro)**:
  - `--page-bg-light` (Fondo general para Modo Claro) y `--page-bg-dark` (Fondo general para Modo Oscuro), personalizables desde la pestaña de Personalización.
- **Colores Duales de Botones y Widgets (Modo Claro y Modo Oscuro)**:
  - Botones primarios: `--btn-bg-light`, `--btn-text-light`, `--btn-bg-dark`, `--btn-text-dark` resueltos automáticamente vía `light-dark()` y `color-scheme`.
  - Widgets / Superficies / Acentos: `--widget-bg-light`, `--widget-border-light`, `--widget-accent-light`, `--widget-bg-dark`, `--widget-border-dark`, `--widget-accent-dark`.
- **Tipografía y Escala Global**:
  - Fuentes oficiales soportadas: `'Space Grotesk'`, `'Inter'`, `'Plus Jakarta Sans'`, y combinación `'Space Grotesk' (Títulos) + 'Inter' (Cuerpo)`.
  - Escala tipográfica global (`--base-font-size`): `compact` (13px), `normal` (14px), `comfortable` (15px), `large` (16px).
- **Moneda Global**:
  - Todo importe monetario en cualquier módulo del sistema debe formatearse exclusivamente mediante la utilidad global `formatSystemCurrency(amount)`.

---

## 5. Sistema Global de Tablas y Cards Responsivas Desglosables
- Todas las tablas del sistema deben renderizarse usando el motor global `renderGlobalDataTable()` o la clase `.crm-global-table`.
- **Modelos Globales de Tabla**: El sistema aplica automáticamente el estilo elegido en Personalización (`modern-minimal`, `striped-corporate`, `bordered-grid`, `floating-rows`).
- **Regla Responsiva de Conversión a Cards Desglosables**:
  - En resoluciones móviles/tablets o contenedores estrechos (`< 760px`), toda tabla se transforma automáticamente en **Cards Modernas**.
  - **Regla de Desglose (> 4 elementos)**: Si una fila posee más de 4 columnas/atributos de datos, la Card muestra los primeros 4 campos principales en la vista compacta y agrupa el resto dentro de un bloque **desglosable interactivo ("Ver más detalles" / "Ocultar detalles")**.

---

## 6. Motor Global de Notificaciones (Toasts) y Modales de Confirmación
- **Notificaciones (`showSystemToast`)**: Respetan siempre la posición global (`top-right`, `top-left`, `top-center`, `bottom-right`, `bottom-left`, `bottom-center`) y el estilo visual global (`minimal`, `glass`, `filled`, `bordered-accent`, `pill`) usando `popover="manual"`.
- **Modales de Confirmación (`showSystemConfirmModal`)**: Respetan el estilo visual global (`modern-clean`, `glassmorphism`, `corporate-bordered`, `elevated-bold`) y la posición global (`center`, `top-center`, `bottom-sheet`, `top-right`, `bottom-right`) sobre `<dialog closedby="any">`.

---

## 7. Regla PWA ("Con Toda la Ley")
- **Manifiesto Dinámico (`/manifest.webmanifest`)**: Generado dinámicamente por el servidor reflejando el `commercial_name`, colores de tema y el **Logo PWA** subido en Personalización.
- **Favicon y Apple Touch Icon Dinámicos**: Actualizados en caliente desde la pestaña de Personalización.
- **Service Worker (`/sw.js`)**: Activo desde el primer arranque con soporte offline e instalación nativa.

---

## 8. Control de Acceso Basado en Roles (RBAC) con Micro-Permisos
- Cada rol define micro-permisos granulares (`can_view`, `can_create`, `can_edit`, `can_delete`) sobre los módulos activos del sistema (`mensajes` y `configuracion`).

---

## 9. Bandeja Omnicanal y Pestaña de Conexiones
- **Bandeja de Mensajes Principal (`mensajes`)**: Centraliza mensajes entrantes y salientes de **WhatsApp**, **Facebook Messenger**, **Instagram Direct** y **TikTok Business** en una interfaz estilo WhatsApp Web moderna que respeta todos los tokens de personalización global (colores de widgets, botones, fondos claro/oscuro y tipografía).
- ** Pestaña `4. Conexiones` en Configuración**:
  - **WhatsApp Dual**:
    1. **Modo Servidor QR Interno (Tipo WhatsApp Web)**: Escaneo de código QR en un nodo interno del sistema para mensajería directa individual (`wa_active_mode = 'qr'`).
    2. **Modo WhatsApp Cloud API Oficial**: Conexión con credenciales de Meta (`Phone Number ID`, `WABA ID`, `Access Token`, `Webhook`) que desbloquea **Mensajes Masivos (Broadcast)**, **Chatbot IA Automático** y flujos complejos (`wa_active_mode = 'api'`).
  - **Conexión Rápida de Redes Sociales**: Integración en 1 clic o con credenciales para **Facebook Messenger**, **Instagram Direct** y **TikTok Business**.
