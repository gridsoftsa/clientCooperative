import type { NavMenu, NavMenuItems } from '~/types/nav'
import { showCreditLinkMenu } from '~/constants/archival-credit-storage'
import { VENTANILLA_AUTOMATIC_CHANNELS_ENABLED } from '~/constants/ventanilla'

export const navMenu: NavMenu[] = [
  {
    heading: 'General',
    items: [
      {
        title: 'Dashboard',
        icon: 'i-lucide-home',
        link: '/',
        anyPermission: ['dashboard_ver', 'ventanilla_dashboard_ver'],
      },
      {
        title: 'Comunicados',
        icon: 'i-lucide-megaphone',
        link: '/comunicados',
        permission: 'comunicados_ver',
        module: 'gestion_documental',
      },
      {
        title: 'Notificaciones',
        icon: 'i-lucide-bell',
        link: '/notificaciones',
      },
      {
        title: 'Mis colaboraciones',
        icon: 'i-lucide-users',
        link: '/workflow/colaboracion',
        permission: 'workflow_colaborar',
        module: 'gestion_documental',
      },
      {
        title: 'Reportes',
        icon: 'i-lucide-chart-column',
        link: '/reportes',
        permission: 'reportes_ver',
        module: 'creditos',
      },
      /* {
        title: 'Email',
        icon: 'i-lucide-mail',
        link: '/email',
      },
      {
        title: 'Tasks',
        icon: 'i-lucide-calendar-check-2',
        link: '/tasks',
      }, */
    ],
  },
  {
    heading: 'Crédito',
    items: [
      {
        title: 'Radicación',
        icon: 'i-lucide-file-text',
        link: '/radicacion',
        permission: 'radicacion_ver',
        module: 'creditos',
      },
      {
        title: 'Documentación',
        icon: 'i-lucide-folder-archive',
        link: '/documentacion',
        permission: 'documentacion_ver',
        module: 'creditos',
      },
      {
        title: 'Explorador de documentos',
        icon: 'i-lucide-folders',
        link: '/documentacion/explorador',
        permission: 'documentacion_ver',
        modules: ['creditos', 'gestion_documental'],
      },
      {
        title: 'Asociados',
        icon: 'i-lucide-user-check',
        link: '/asociados',
        permission: 'asociados_ver',
        module: 'creditos',
      },
    ],
  },
  {
    heading: 'Gestión documental',
    items: [
      {
        title: 'Workflow',
        icon: 'i-lucide-kanban-square',
        module: 'gestion_documental',
        anyPermission: ['workflow_ver', 'workflow_definir', 'workflow_colaborar'],
        children: [
          {
            title: 'Tablero de tareas',
            link: '/workflow',
            permission: 'workflow_ver',
          },
          {
            title: 'Bandeja lista',
            link: '/workflow/bandeja',
            permission: 'workflow_ver',
          },
          {
            title: 'Mis colaboraciones',
            link: '/workflow/colaboracion',
            permission: 'workflow_colaborar',
          },
          {
            title: 'Reportes',
            link: '/workflow/reportes',
            permission: 'workflow_ver',
          },
          {
            title: 'Configurar flujos',
            link: '/workflow/configuracion',
            permission: 'workflow_definir',
          },
        ],
      },
      {
        title: 'Ventanilla única',
        icon: 'i-lucide-inbox',
        module: 'gestion_documental',
        anyPermission: ['ventanilla_ver', 'ventanilla_clasificar', 'ventanilla_sla_configurar'],
        children: [
          {
            title: 'Radicados',
            link: '/ventanilla',
            permission: 'ventanilla_ver',
          },
          {
            title: 'Bandeja de clasificación',
            link: '/ventanilla/bandeja',
            permission: 'ventanilla_clasificar',
          },
          {
            title: 'Cumplimiento SLA',
            link: '/ventanilla/cumplimiento',
            permission: 'ventanilla_ver',
          },
          {
            title: 'Notificaciones',
            link: '/notificaciones',
            permission: 'ventanilla_ver',
          },
          {
            title: 'SLA',
            link: '/ventanilla/sla',
            permission: 'ventanilla_sla_configurar',
          },
          ...(VENTANILLA_AUTOMATIC_CHANNELS_ENABLED
            ? [{
              title: 'Canales automáticos',
              link: '/ventanilla/canales',
              permission: 'ventanilla_sla_configurar',
            }]
            : []),
        ],
      },
      {
        title: 'Expedientes',
        icon: 'i-lucide-archive',
        module: 'gestion_documental',
        anyPermission: [
          'expedientes_ver',
          'expedientes_area_ver',
          'expedientes_biblioteca_ver',
          'expedientes_tipos_configurar',
          'expedientes_enlace_credito_configurar',
          'expedientes_reportes_ver',
          'expedientes_alertas_configurar',
          'expedientes_acceso_gestionar',
          'expedientes_acceso_reporte',
        ],
        children: [
          {
            title: 'Listado',
            link: '/expedientes',
            permission: 'expedientes_ver',
          },
          {
            title: 'Documentos maestros',
            link: '/expedientes/maestros',
            permission: 'expedientes_ver',
          },
          {
            title: 'Biblioteca institucional',
            link: '/biblioteca',
            permission: 'expedientes_biblioteca_ver',
          },
          {
            title: 'Repositorio por área',
            link: '/expedientes/area',
            permission: 'expedientes_area_ver',
          },
          {
            title: 'Tipos de expediente',
            link: '/expedientes/tipos',
            permission: 'expedientes_tipos_configurar',
          },
          {
            title: 'Enlace crédito',
            link: '/expedientes/enlace-credito',
            permission: 'expedientes_enlace_credito_configurar',
            hidden: !showCreditLinkMenu,
          },
          {
            title: 'Control de acceso',
            link: '/expedientes/acceso',
            permission: 'expedientes_acceso_gestionar',
          },
          {
            title: 'Reportes',
            link: '/expedientes/reportes',
            anyPermission: ['expedientes_reportes_ver', 'expedientes_acceso_reporte'],
          },
          {
            title: 'Auditoría',
            link: '/gestion-documental/auditoria?area=expedientes',
            permission: 'expedientes_ver',
          },
          {
            title: 'Config. alertas',
            link: '/expedientes/alertas',
            permission: 'expedientes_alertas_configurar',
          },
        ],
      },
      {
        title: 'Auditoría',
        icon: 'i-lucide-clipboard-list',
        link: '/gestion-documental/auditoria',
        module: 'gestion_documental',
        anyPermission: [
          'auditoria_ver',
          'trd_auditoria_ver',
          'expedientes_ver',
          'ventanilla_ver',
          'workflow_ver',
          'estructura_org_ver',
          'comunicados_ver',
        ],
      },
    ],
  },
  {
    heading: 'Organización',
    items: [
      {
        title: 'Estructura',
        icon: 'i-lucide-file-text',
        module: 'gestion_documental',
        anyPermission: [
          'estructura_org_ver',
          'estructura_org_organigrama_ver',
        ],
        children: [
          {
            title: 'Resumen',
            link: '/settings/organizational-structure',
            permission: 'estructura_org_ver',
            hidden: true,
          },
          {
            title: 'Proveedores',
            link: '/settings/organizational-structure/suppliers',
            permission: 'estructura_org_ver',
          },
          {
            title: 'Directorio',
            link: '/settings/organizational-structure/directory',
            permission: 'estructura_org_ver',
          },
          {
            title: 'Áreas productoras',
            link: '/settings/organizational-structure/tree',
            permission: 'estructura_org_organigrama_ver',
            strictPermission: true,
          },
        ],
      },
      {
        title: 'TRD y archivo',
        icon: 'i-lucide-archive',
        module: 'gestion_documental',
        anyPermission: ['trd_catalogo_ver', 'trd_tablas_ver', 'expedientes_tipos_configurar'],
        children: [
          {
            title: 'Resumen',
            link: '/settings/archival',
            anyPermission: ['trd_catalogo_ver', 'trd_tablas_ver', 'expedientes_tipos_configurar'],
            hidden: true,
          },
          {
            title: 'Catálogo (series)',
            link: '/settings/archival/catalog/series',
            permission: 'trd_catalogo_ver',
            hidden: true,
          },
          {
            title: 'Tablas TRD',
            link: '/settings/archival/trd',
            permission: 'trd_tablas_ver',
          },
          {
            title: 'TRD vigente',
            link: '/settings/archival/trd/consult',
            permission: 'trd_tablas_ver',
          },
          {
            title: 'Ubicación TRD del acta',
            link: '/settings/archival/transfers/trd-filing',
            anyPermission: ['trd_tablas_editar', 'trd_tablas_ver', 'trd_catalogo_ver'],
          },
          {
            title: 'Ciclo de vida',
            link: '/settings/archival/lifecycle',
            anyPermission: ['trd_ciclo_vida_ver', 'trd_tablas_ver', 'trd_catalogo_ver'],
          },
          {
            title: 'Transferencias',
            link: '/settings/archival/transfers',
            anyPermission: ['trd_ciclo_vida_ver', 'trd_tablas_ver', 'trd_catalogo_ver'],
          },
          {
            title: 'Disposición final',
            link: '/settings/archival/disposition',
            anyPermission: ['trd_disposicion_ver', 'trd_tablas_ver', 'trd_catalogo_ver'],
          },
          {
            title: 'Metadatos',
            link: '/settings/archival/metadata/schemas',
            permission: 'trd_metadatos_ver',
          },
          {
            title: 'Auditoría catálogo/TRD',
            link: '/gestion-documental/auditoria?area=trd',
            anyPermission: ['trd_auditoria_ver', 'auditoria_ver'],
          },
          {
            title: 'Reportes archivísticos',
            link: '/settings/archival/reports',
            anyPermission: ['trd_catalogo_ver', 'trd_tablas_ver', 'trd_reportes_ver'],
          },
        ],
      },
    ],
  },
  {
    heading: 'Sistema',
    items: [
      {
        title: 'Parametrización',
        icon: 'i-lucide-settings-2',
        children: [
          {
            title: 'Plantillas',
            icon: 'i-lucide-layout-template',
            link: '/parametrizacion/plantillas',
            permission: 'plantillas_ver',
            module: 'creditos',
          },
          {
            title: 'Radicación',
            icon: 'i-lucide-file-text',
            link: '/parametrizacion/radicacion',
            permission: 'plantillas_ver',
            module: 'creditos',
          },
          {
            title: 'Plantilla Score',
            icon: 'i-lucide-file-spreadsheet',
            link: '/parametrizacion/plantilla-score',
            permission: 'plantilla_score_ver',
            module: 'creditos',
          },
          {
            title: 'Estructura',
            icon: 'i-lucide-building-2',
            link: '/parametrizacion/estructura',
            anyPermission: ['plantillas_ver', 'estructura_org_ver'],
            module: 'gestion_documental',
          },
          {
            title: 'Ventanilla única',
            icon: 'i-lucide-inbox',
            link: '/parametrizacion/ventanilla-unica',
            module: 'gestion_documental',
            anyPermission: [
              'ventanilla_configurar',
              'plantillas_ver',
              'ventanilla_ver',
              'ventanilla_crear',
            ],
          },
          {
            title: 'Comunicados',
            icon: 'i-lucide-megaphone',
            link: '/parametrizacion/comunicados',
            permission: 'comunicados_parametrizar',
            module: 'gestion_documental',
          },
          {
            title: 'Biblioteca institucional',
            icon: 'i-lucide-library',
            link: '/parametrizacion/biblioteca-institucional',
            anyPermission: ['plantillas_ver', 'expedientes_biblioteca_ver'],
            module: 'gestion_documental',
          },
        ],
      },
      {
        title: 'Auditoría',
        icon: 'i-lucide-clipboard-list',
        link: '/audits',
        permission: 'auditoria_ver',
      },
      {
        title: 'Configuración',
        icon: 'i-lucide-settings',
        anyPermission: [
          'perfil_ver',
          'cuenta_ver',
          'apariencia_ver',
          'notificaciones_ver',
          'display_ver',
          'empresa_ver',
          'seguridad_ver',
          'usuarios_ver',
          'sucursales_ver',
          'estructura_org_ver',
          'grupos_trabajo_ver',
          'suplencias_delegaciones_ver',
          'estructura_org_importar_ver',
          'roles_ver',
          'auditoria_ver',
          'manual_ver',
        ],
        children: [
          {
            title: 'Datos personales',
            icon: 'i-lucide-user',
            link: '/settings/profile',
            permission: 'perfil_ver',
          },
          {
            title: 'Contraseña',
            icon: 'i-lucide-key',
            link: '/settings/account',
            permission: 'cuenta_ver',
          },
          {
            title: 'Apariencia',
            icon: 'i-lucide-palette',
            link: '/settings/appearance',
            permission: 'apariencia_ver',
          },
          {
            title: 'Empresa e identidad visual',
            icon: 'i-lucide-building',
            link: '/settings/company',
            permission: 'empresa_ver',
          },
          {
            title: 'Seguridad',
            icon: 'i-lucide-shield',
            link: '/settings/security',
            permission: 'seguridad_ver',
          },
          {
            title: 'Usuarios',
            icon: 'i-lucide-users',
            link: '/settings/users',
            permission: 'usuarios_ver',
          },
          {
            title: 'Agencias',
            icon: 'i-lucide-building-2',
            link: '/settings/organizational-structure/offices',
            anyPermission: ['estructura_org_ver', 'sucursales_ver'],
            module: 'gestion_documental',
          },
          {
            title: 'Áreas y dependencias',
            icon: 'i-lucide-network',
            link: '/settings/organizational-structure/units',
            permission: 'estructura_org_ver',
            module: 'gestion_documental',
          },
          {
            title: 'Cargos',
            icon: 'i-lucide-briefcase',
            link: '/settings/organizational-structure/positions',
            permission: 'estructura_org_ver',
            module: 'gestion_documental',
          },
          {
            title: 'Funcionarios',
            icon: 'i-lucide-id-card',
            link: '/settings/organizational-structure/staff',
            permission: 'estructura_org_ver',
            module: 'gestion_documental',
          },
          {
            title: 'Grupos y comités',
            icon: 'i-lucide-users-round',
            link: '/settings/organizational-structure/work-groups',
            anyPermission: ['grupos_trabajo_ver', 'estructura_org_ver'],
            module: 'gestion_documental',
          },
          {
            title: 'Backup',
            icon: 'i-lucide-user-round-cog',
            link: '/settings/organizational-structure/delegations',
            anyPermission: ['suplencias_delegaciones_ver', 'estructura_org_ver'],
            module: 'gestion_documental',
          },
          {
            title: 'Importar Excel',
            icon: 'i-lucide-file-spreadsheet',
            link: '/settings/organizational-structure/import',
            anyPermission: ['estructura_org_importar_ver', 'estructura_org_ver'],
            module: 'gestion_documental',
          },
          {
            title: 'Roles',
            icon: 'i-lucide-shield-check',
            link: '/settings/roles',
            permission: 'roles_ver',
          },
          {
            title: 'Auditoría',
            icon: 'i-lucide-clipboard-list',
            link: '/settings/audit',
            permission: 'auditoria_ver',
          },
          {
            title: 'Manual',
            icon: 'i-lucide-book-open',
            link: '/settings/manual',
            permission: 'manual_ver',
          },
        ],
      },
    ],
  },
  /* {
    heading: 'Apps',
    items: [
      {
        title: 'Kanban Board',
        icon: 'i-lucide-kanban',
        link: '/kanban',
        new: true,
      },
    ],
  }, */
  /* {
    heading: 'Components',
    items: [
      {
        title: 'Components',
        icon: 'i-lucide-component',
        children: [
          {
            title: 'Accordion',
            icon: 'i-lucide-circle',
            link: '/components/accordion',
          },
          {
            title: 'Alert',
            icon: 'i-lucide-circle',
            link: '/components/alert',
          },
          {
            title: 'Alert Dialog',
            icon: 'i-lucide-circle',
            link: '/components/alert-dialog',
          },
          {
            title: 'Aspect Ratio',
            icon: 'i-lucide-circle',
            link: '/components/aspect-ratio',
          },
          {
            title: 'Avatar',
            icon: 'i-lucide-circle',
            link: '/components/avatar',
          },
          {
            title: 'Badge',
            icon: 'i-lucide-circle',
            link: '/components/badge',
          },
          {
            title: 'Breadcrumb',
            icon: 'i-lucide-circle',
            link: '/components/breadcrumb',
          },
          {
            title: 'Button',
            icon: 'i-lucide-circle',
            link: '/components/button',
          },
          {
            title: 'Calendar',
            icon: 'i-lucide-circle',
            link: '/components/calendar',
          },
          {
            title: 'Card',
            icon: 'i-lucide-circle',
            link: '/components/card',
          },
          {
            title: 'Carousel',
            icon: 'i-lucide-circle',
            link: '/components/carousel',
          },
          {
            title: 'Checkbox',
            icon: 'i-lucide-circle',
            link: '/components/checkbox',
          },
          {
            title: 'Collapsible',
            icon: 'i-lucide-circle',
            link: '/components/collapsible',
          },
          {
            title: 'Combobox',
            icon: 'i-lucide-circle',
            link: '/components/combobox',
          },
          {
            title: 'Command',
            icon: 'i-lucide-circle',
            link: '/components/command',
          },
          {
            title: 'Context Menu',
            icon: 'i-lucide-circle',
            link: '/components/context-menu',
          },
          {
            title: 'Dialog',
            icon: 'i-lucide-circle',
            link: '/components/dialog',
          },
          {
            title: 'Drawer',
            icon: 'i-lucide-circle',
            link: '/components/drawer',
          },
          {
            title: 'Dropdown Menu',
            icon: 'i-lucide-circle',
            link: '/components/dropdown-menu',
          },
          {
            title: 'Form',
            icon: 'i-lucide-circle',
            link: '/components/form',
          },
          {
            title: 'Hover Card',
            icon: 'i-lucide-circle',
            link: '/components/hover-card',
          },
          {
            title: 'Input',
            icon: 'i-lucide-circle',
            link: '/components/input',
          },
          {
            title: 'Item',
            icon: 'i-lucide-circle',
            link: '/components/item',
            new: true,
          },
          {
            title: 'kbd',
            icon: 'i-lucide-circle',
            link: '/components/kbd',
            new: true,
          },
          {
            title: 'Label',
            icon: 'i-lucide-circle',
            link: '/components/label',
          },
          {
            title: 'Menubar',
            icon: 'i-lucide-circle',
            link: '/components/menubar',
          },
          {
            title: 'Navigation Menu',
            icon: 'i-lucide-circle',
            link: '/components/navigation-menu',
          },
          {
            title: 'Number Field',
            icon: 'i-lucide-circle',
            link: '/components/number-field',
          },
          {
            title: 'Pagination',
            icon: 'i-lucide-circle',
            link: '/components/pagination',
          },
          {
            title: 'PIN Input',
            icon: 'i-lucide-circle',
            link: '/components/pin-input',
          },
          {
            title: 'Popover',
            icon: 'i-lucide-circle',
            link: '/components/popover',
          },
          {
            title: 'Progress',
            icon: 'i-lucide-circle',
            link: '/components/progress',
          },
          {
            title: 'Radio Group',
            icon: 'i-lucide-circle',
            link: '/components/radio-group',
          },
          {
            title: 'Range Calendar',
            icon: 'i-lucide-circle',
            link: '/components/range-calendar',
          },
          {
            title: 'Resizable',
            icon: 'i-lucide-circle',
            link: '/components/resizable',
          },
          {
            title: 'Scroll Area',
            icon: 'i-lucide-circle',
            link: '/components/scroll-area',
          },
          {
            title: 'Select',
            icon: 'i-lucide-circle',
            link: '/components/select',
          },
          {
            title: 'Separator',
            icon: 'i-lucide-circle',
            link: '/components/separator',
          },
          {
            title: 'Sheet',
            icon: 'i-lucide-circle',
            link: '/components/sheet',
          },
          {
            title: 'Skeleton',
            icon: 'i-lucide-circle',
            link: '/components/skeleton',
          },
          {
            title: 'Slider',
            icon: 'i-lucide-circle',
            link: '/components/slider',
          },
          {
            title: 'Sonner',
            icon: 'i-lucide-circle',
            link: '/components/sonner',
          },
          {
            title: 'Stepper',
            icon: 'i-lucide-circle',
            link: '/components/stepper',
          },
          {
            title: 'Switch',
            icon: 'i-lucide-circle',
            link: '/components/switch',
          },
          {
            title: 'Table',
            icon: 'i-lucide-circle',
            link: '/components/table',
          },
          {
            title: 'Tabs',
            icon: 'i-lucide-circle',
            link: '/components/tabs',
          },
          {
            title: 'Tags Input',
            icon: 'i-lucide-circle',
            link: '/components/tags-input',
          },
          {
            title: 'Textarea',
            icon: 'i-lucide-circle',
            link: '/components/textarea',
          },
          {
            title: 'Toast',
            icon: 'i-lucide-circle',
            link: '/components/toast',
          },
          {
            title: 'Toggle',
            icon: 'i-lucide-circle',
            link: '/components/toggle',
          },
          {
            title: 'Toggle Group',
            icon: 'i-lucide-circle',
            link: '/components/toggle-group',
          },
          {
            title: 'Tooltip',
            icon: 'i-lucide-circle',
            link: '/components/tooltip',
          },
        ],
      },
    ],
  }, */
]

export const navMenuBottom: NavMenuItems = [
  /* {
    title: 'Help & Support',
    icon: 'i-lucide-circle-help',
    link: 'https://github.com/dianprata/nuxt-shadcn-dashboard',
  },
  {
    title: 'Feedback',
    icon: 'i-lucide-send',
    link: 'https://github.com/dianprata/nuxt-shadcn-dashboard',
  }, */
]
