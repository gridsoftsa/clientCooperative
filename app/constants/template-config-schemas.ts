/**
 * Esquemas de configuración para la página de configurar plantillas.
 * Define orden, tipos de campo y fórmulas por template_key.
 */
import { computeFormula } from '~/constants/credits-financial-templates'
import { getAvesCostBreakdownFieldKeys } from '~/constants/aves-cost-breakdown'
import { getCicloCortoCostBreakdownFieldKeys } from '~/constants/cultivo-ciclo-corto-cost-breakdown'

/** Valor por defecto en configuración / radicación — ciclo terneros (meses), ganado doble propósito. */
export const GANADO_DOBLE_CICLO_TERNEROS_MESES_DEFAULT = 8

/** Valor por defecto — ciclo producción leche (meses), ganado doble propósito. */
export const GANADO_DOBLE_CICLO_LECHE_MESES_DEFAULT = 8

/** Valor por defecto — tasa de mortalidad (%), ganado doble propósito. */
export const GANADO_DOBLE_TASA_MORTALIDAD_PCT_DEFAULT = 10

/** Valor por defecto — duración del ciclo (días), cerdos de cría. */
export const CERDOS_CRIA_DURACION_CICLO_DIAS_DEFAULT = 45

/** Valor por defecto — precio cerdo destetado (COP), cerdos de cría. */
export const CERDOS_CRIA_PRECIO_CERDO_DESTETADO_DEFAULT = 450_000

/** Valor por defecto — duración del ciclo (meses), cerdos de ceba. */
export const CERDOS_CEBA_DURACION_CICLO_MESES_DEFAULT = 4

/** Valor por defecto — precio kg en pie (COP), cerdos de ceba. */
export const CERDOS_CEBA_PRECIO_KG_PIE_DEFAULT = 9_500

/** Valor por defecto — tiempo ciclo de engorde (días), pollos de engorde. */
export const POLLOS_ENGORDE_TIEMPO_CICLO_DIAS_DEFAULT = 45

/** Valor por defecto — tiempo ciclo de engorde (días), peces (tilapia/cachama/otros). */
export const PESES_TILAPIA_TIEMPO_CICLO_DIAS_DEFAULT = 180

/** Valor por defecto — duración (meses) en producción, cultivos permanentes. */
export const CULTIVO_PERMANENTE_DURACION_MESES_DEFAULT = 12

/** Valor por defecto — duración del ciclo (meses), caña de azúcar (panela). */
export const CANA_PANELA_DURACION_CICLO_MESES_DEFAULT = 18

/** Valor por defecto — kg por hectárea, caña de azúcar (panela). */
export const CANA_PANELA_CANT_KG_HECTAREA_DEFAULT = 10_000

/** Valor por defecto — % contribución (plantilla servicios), p. ej. 20 → 20 % en fórmulas. */
export const SERVICIOS_PCT_CONTRIBUCION_DEFAULT = 20

export type TemplateConfigFieldType = 'money' | 'number' | 'text' | 'formula'

export interface TemplateConfigField {
  key: string
  label: string
  type: TemplateConfigFieldType
  /** Para type='formula': clave de la fórmula en formulaComputers */
  formulaKey?: string
  /** Fórmula legible para mostrar (ej: "precio compra ÷ precio kg") */
  formulaDisplay?: string
  /** Si true, el campo existe en config pero no se muestra en la UI de configuración */
  hidden?: boolean
}

export interface TemplateConfigSchema {
  template_key: string
  sections: Array<{
    key: string
    title?: string
    fields: TemplateConfigField[]
    /** Layout alternativo: tabla de desglose de costos (aves-ponedoras, cultivo-ciclo-corto) */
    layout?: 'avesCostBreakdownTable' | 'cultivoCicloCortoCostBreakdownTable' | 'cultivoPermanenteFinagroTable' | 'cultivoPermanenteReferencia' | 'auxiliaryDocumentsChecklist' | 'documentationInsurabilityDocumentsChecklist' | 'creditDecisionDocuments'
    /**
     * Si true, en radicación los campos de esta sección no se marcan solo lectura aunque vengan de la plantilla
     * (el deudor puede ajustarlos en radicación mientras no se use esta bandera en esa sección).
     */
    excludeFromRadicacionReadonly?: boolean
  }>
}

const schemaGanadoCeba: TemplateConfigSchema = {
  template_key: 'ganado-ceba',
  sections: [
    {
      key: 'valores',
      title: 'Valores estandarizados',
      fields: [
        { key: 'precio_compra_animal', label: 'Precio compra por animal', type: 'money' },
        { key: 'precio_kg_animal', label: 'Precio por kg', type: 'money' },
        {
          key: 'peso_kg_inicial',
          label: 'Peso inicial (kg)',
          type: 'formula',
          formulaKey: 'ganado_ceba_peso_inicial',
          formulaDisplay: 'compra ÷ precio kg',
        },
        { key: 'peso_kg_final', label: 'Peso final kg', type: 'number' },
        { key: 'costo_por_kg', label: 'Costo por kg', type: 'money' },
      ],
    },
    {
      key: 'informacion_referencia',
      title: 'Información de referencia',
      fields: [
        { key: 'ref_levante_edad', label: 'Ref. levante edad', type: 'text' },
        { key: 'ref_levante_peso', label: 'Ref. levante peso', type: 'text' },
        { key: 'ref_ceba_edad', label: 'Ceba edad', type: 'text' },
        { key: 'ref_ceba_peso', label: 'Ref. ceba peso', type: 'text' },
      ],
    },
  ],
}

const schemaCerdosCria: TemplateConfigSchema = {
  template_key: 'cerdos-cria',
  sections: [
    {
      key: 'valores_estandar_cerda',
      title: 'Valores estándar por cerda',
      fields: [
        { key: 'lechones_destetados', label: 'Lechones destetados', type: 'number' },
        { key: 'peso_final_destete_kg', label: 'Peso final del destete (kg)', type: 'number' },
        { key: 'precio_cerdo_destetado', label: 'Precio cerdo destetado', type: 'money' },
      ],
    },
    {
      key: 'parametros_ciclo',
      title: 'Parámetros del ciclo',
      fields: [
        { key: 'duracion_ciclo_dias', label: 'Duración del ciclo (días)', type: 'number' },
      ],
    },
    {
      key: 'costos',
      title: 'Discriminación de costos',
      fields: [
        { key: 'pct_costos_estandar', label: '% de costo estándar', type: 'number' },
        { key: 'pct_sostenimiento_madre', label: 'Sostenimiento de madre – %', type: 'number' },
        { key: 'pct_alimentacion_lechon', label: 'Alimentación lechón – %', type: 'number' },
        { key: 'pct_medicamento_complementos', label: 'Medicamento y complementos – %', type: 'number' },
        { key: 'pct_mano_obra_cerdos', label: 'Mano de obra – %', type: 'number' },
        { key: 'pct_mantenimiento_infraestructura', label: 'Mantenimiento infraestructura – %', type: 'number' },
      ],
    },
  ],
}

const schemaCerdosCeba: TemplateConfigSchema = {
  template_key: 'cerdos-ceba',
  sections: [
    {
      key: 'valores_estandar_cerdo_ceba',
      title: 'Valores estándar por cerdo',
      fields: [
        { key: 'peso_promedio_kg_ceba', label: 'Peso final para la venta (kg)', type: 'number' },
        { key: 'precio_kg_pie', label: 'Precio de kg en pie', type: 'money' },
      ],
    },
    {
      key: 'parametros_ciclo',
      title: 'Parámetros del ciclo',
      fields: [
        { key: 'duracion_ciclo_meses', label: 'Duración del ciclo (meses)', type: 'number' },
      ],
    },
    {
      key: 'costos',
      title: 'Discriminación de costos',
      fields: [
        { key: 'pct_costos_estandar', label: '% de costo estándar', type: 'number' },
        { key: 'pct_lechon_destetado', label: 'Lechón destetado – %', type: 'number' },
        { key: 'pct_alimentacion_ceba', label: 'Alimentación – %', type: 'number' },
        { key: 'pct_medicamento_complementos_ceba', label: 'Medicamento y complementos – %', type: 'number' },
        { key: 'pct_mano_obra_ceba', label: 'Mano de obra – %', type: 'number' },
      ],
    },
  ],
}

const schemaPollosEngorde: TemplateConfigSchema = {
  template_key: 'pollos-engorde',
  sections: [
    {
      key: 'valores_estandar_fenavi',
      title: 'Valores estándar FENAVI',
      fields: [
        { key: 'pct_costos_estandar', label: '% de costo estándar', type: 'number' },
        { key: 'peso_kg_venta', label: 'Peso kg venta', type: 'number' },
        { key: 'precio_venta_pie_kg', label: 'Precio de venta en pie kg', type: 'money' },
        { key: 'costo_kg_venta', label: 'Costo x kg venta', type: 'money' },
        { key: 'tasa_mortalidad_pct', label: 'Tasa mortalidad (%)', type: 'number' },
        { key: 'precio_libra_conversion', label: 'Precio de libra conversión', type: 'money' },
        {
          key: 'precio_kg_pie_fenavi',
          label: 'Precio kg en pie FENAVI (referencia)',
          type: 'money',
        },
      ],
    },
    {
      key: 'parametros_ciclo_engorde',
      title: 'Parámetros de ciclo (radicación)',
      fields: [
        {
          key: 'tiempo_ciclo_dias',
          label: 'Tiempo ciclo de engorde (días)',
          type: 'number',
        },
      ],
    },
  ],
}

const schemaAvesPonedoras: TemplateConfigSchema = {
  template_key: 'aves-ponedoras',
  sections: [
    {
      key: 'valores_estandar_fenavi',
      title: 'Valores estándar FENAVI',
      fields: [
        { key: 'pct_costos_estandar', label: '% de costo estándar', type: 'number' },
        { key: 'pct_costo_huevo', label: '% Costo x huevo', type: 'number' },
        { key: 'pct_mortalidad_postura', label: '% Mortalidad y postura', type: 'number' },
        { key: 'produccion_huevos_ave', label: 'Producción huevos x ave', type: 'number' },
      ],
    },
    {
      key: 'desglose_costos',
      title: 'Desglose de costos (SIPSA pequeño productor Santander)',
      layout: 'avesCostBreakdownTable',
      fields: [],
    },
  ],
}

const schemaGanadoDobleProposito: TemplateConfigSchema = {
  template_key: 'ganado-doble-proposito',
  sections: [
    {
      key: 'parametros_crias',
      title: 'Parámetros de crías',
      fields: [
        { key: 'porcentaje_sensibilizacion', label: '% Sensibilización (para número de crías ≥ 10)', type: 'number' },
        {
          key: 'ciclo_produccion_terneros_meses',
          label: 'Ciclo de producción terneros (meses)',
          type: 'number',
        },
      ],
    },
    {
      key: 'parametros_leche',
      title: 'Parámetros de recolección de leche',
      fields: [
        {
          key: 'ciclo_produccion_leche',
          label: 'Ciclo de producción leche (meses)',
          type: 'number',
        },
        {
          key: 'produccion_litros_vaca',
          label: 'Producción en litros',
          type: 'number',
        },
        {
          key: 'pct_costo_produccion_estandar',
          label: 'Costo de producción estándar (%)',
          type: 'number',
        },
      ],
    },
    {
      key: 'tasa_mortalidad',
      title: 'Tasa de mortalidad',
      fields: [
        { key: 'pct_tasa_mortalidad', label: 'Tasa de mortalidad (%)', type: 'number' },
      ],
    },
    {
      key: 'discriminacion_costos',
      title: 'Discriminación de costos',
      fields: [
        { key: 'pct_alimentacion', label: 'Alimentación – %', type: 'number' },
        { key: 'pct_mano_obra', label: 'Mano de obra – %', type: 'number' },
        { key: 'pct_mantenimiento_pasturas', label: 'Mantenimiento pasturas – %', type: 'number' },
        { key: 'pct_mantenimiento_infraestructura', label: 'Mantenimiento infraestructura – %', type: 'number' },
        { key: 'pct_insumos_veterinarios', label: 'Insumos veterinarios – %', type: 'number' },
      ],
    },
  ],
}

const schemaCultivoPermanente: TemplateConfigSchema = {
  template_key: 'cultivo-permanente',
  sections: [
    {
      key: 'finagro',
      title: '% Costos y productividad por edad – FINAGRO (rangos configurables por producto)',
      layout: 'cultivoPermanenteFinagroTable',
      fields: [],
    },
    {
      key: 'referencia',
      title: 'Información de referencia y valores estándar',
      layout: 'cultivoPermanenteReferencia',
      fields: [],
    },
  ],
}

const schemaCultivoCicloCorto: TemplateConfigSchema = {
  template_key: 'cultivo-ciclo-corto',
  sections: [
    {
      key: 'discriminacion_costos',
      title: 'Discriminación de costos',
      layout: 'cultivoCicloCortoCostBreakdownTable',
      fields: [],
    },
    {
      key: 'estandar',
      title: 'Valores estándar Finagro (referencia)',
      fields: [
        { key: 'pct_costos_kg', label: '% de costos x kg estándar', type: 'number' },
        { key: 'duracion_ciclo_meses', label: 'Duración del ciclo (meses)', type: 'number' },
        { key: 'kg_x_ha', label: 'KG x hectárea', type: 'number' },
        { key: 'plantas_x_ha', label: 'Plantas x hectárea', type: 'number' },
        { key: 'cuantas_plantas', label: '¿Cuántas plantas?', type: 'number' },
        {
          key: 'plantas_x_ha_div_cuantas',
          label: 'Plantas x ha ÷ Cuántas plantas',
          type: 'formula',
          formulaKey: 'cultivo_ciclo_corto_plantas_x_ha_div_cuantas',
          formulaDisplay: 'plantas x hectárea ÷ cuántas plantas',
        },
      ],
    },
  ],
}

const schemaPecesTilapia: TemplateConfigSchema = {
  template_key: 'peces-tilapia',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'peces_por_estanque', label: 'Peces por estanque', type: 'number' },
        { key: 'unidad_por_m2', label: 'Unidad por m²', type: 'number' },
        { key: 'peso_final_libras', label: 'Peso final en libras', type: 'number' },
        { key: 'duracion_ciclo_dias', label: 'Duración del ciclo (días)', type: 'number' },
        {
          key: 'tiempo_ciclo_dias',
          label: 'Tiempo ciclo de engorde (días)',
          type: 'number',
        },
        { key: 'precio_venta_libra', label: 'Precio de venta por libra', type: 'money' },
      ],
    },
    {
      key: 'discriminacion_costos',
      title: 'Discriminación de costos (%)',
      fields: [
        { key: 'pct_costos_estandar', label: '% de costo estándar', type: 'number' },
        { key: 'pct_mano_obra_tilapia', label: 'Mano de obra', type: 'number' },
        { key: 'pct_preparacion_estanque', label: 'Preparación estanque', type: 'number' },
        { key: 'pct_compra_especies', label: 'Compra de especies', type: 'number' },
        { key: 'pct_tratamientos_tilapia', label: 'Tratamientos', type: 'number' },
        { key: 'pct_sacrificio_tilapia', label: 'Sacrificio', type: 'number' },
        { key: 'pct_alimentacion_tilapia', label: 'Alimentación', type: 'number' },
      ],
    },
  ],
}

const schemaCanaPanela: TemplateConfigSchema = {
  template_key: 'cana-panela',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'pct_costos', label: '% de costo estándar', type: 'number' },
        { key: 'duracion_ciclo_meses', label: 'Duración del ciclo (meses)', type: 'number' },
        { key: 'cant_kg_hectarea', label: 'Cant. kg x hectárea', type: 'number' },
      ],
    },
  ],
}

const schemaServicios: TemplateConfigSchema = {
  template_key: 'servicios',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'pct_contribucion', label: '% Contribución', type: 'number' },
        { key: 'semanas_mes_completa_default', label: 'Semanas al mes (días=7, semana completa)', type: 'number', formulaDisplay: 'default 4.75' },
        { key: 'semanas_mes_parcial_default', label: 'Semanas al mes (días<7, semana parcial)', type: 'number', formulaDisplay: 'default 4' },
      ],
    },
  ],
}

const schemaPlantillaComercial: TemplateConfigSchema = {
  template_key: 'plantilla-comercial',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'semanas_mes_default', label: 'Semanas al mes (tabla Semanas)', type: 'number', formulaDisplay: 'tope suma semanas' },
        {
          key: 'semanas_mes_completa_default',
          label: 'Semanas al mes — tabla Días (suma días = 7)',
          type: 'number',
          formulaDisplay: 'default 4.75',
        },
        {
          key: 'semanas_mes_parcial_default',
          label: 'Semanas al mes — tabla Días (suma días menor a 7)',
          type: 'number',
          formulaDisplay: 'default 4',
        },
        { key: 'sensibilizacion', label: '% Sensibilización', type: 'number' },
      ],
    },
  ],
}

const schemaTransporteCarga: TemplateConfigSchema = {
  template_key: 'transporte-carga',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'semanas_mes_default', label: 'Semanas al mes (para cálculos mensuales)', type: 'number', formulaDisplay: '52/12 ≈ 4.33' },
        { key: 'cantidad_viajes_semana', label: 'Cantidad viajes por semana', type: 'number' },
        { key: 'cambios_aceite_anual', label: '# Cambios de aceite (anual)', type: 'number' },
      ],
    },
  ],
}

const schemaTransportePasajeros: TemplateConfigSchema = {
  template_key: 'transporte-pasajeros',
  sections: [
    {
      key: 'valores_estandar',
      title: 'Valores estándar',
      fields: [
        { key: 'semanas_mes_default', label: 'Semanas al mes (para cálculos mensuales)', type: 'number', formulaDisplay: '52/12 ≈ 4.33' },
        { key: 'viajes_semana_default', label: 'Viajes por semana (default)', type: 'number' },
        { key: 'capacidad_buseta_default', label: 'Capacidad buseta (default)', type: 'number' },
        { key: 'pct_ocupacion_ajuste', label: '% Ocupación (ajuste)', type: 'number' },
        { key: 'cambios_aceite_anual', label: '# Cambios de aceite (anual)', type: 'number' },
      ],
    },
  ],
}

/** Reserva sobre ingresos en análisis EMERGENCIA: % deudor / % codeudor (× ingresos disponibles en el formulario). */
const schemaIngAnalisisScore: TemplateConfigSchema = {
  template_key: 'ing',
  sections: [
    {
      key: 'ing',
      title: 'ING (reserva % sobre ingresos disponibles)',
      fields: [
        { key: 'pct_deudor', label: 'Porcentaje deudor (%)', type: 'number' },
        { key: 'pct_codeudor', label: 'Porcentaje codeudor (%)', type: 'number' },
      ],
    },
  ],
}

/** Auxiliary documents checklist (credit application / radicación). */
const schemaAuxiliaryDocuments: TemplateConfigSchema = {
  template_key: 'auxiliary-documents',
  sections: [
    {
      key: 'auxiliary_documents',
      title: 'Documentos por tipo de actividad económica',
      layout: 'auxiliaryDocumentsChecklist',
      fields: [],
    },
  ],
}

const schemaDocumentationInsurabilityDocuments: TemplateConfigSchema = {
  template_key: 'documentation-insurability-documents',
  sections: [
    {
      key: 'documentation_insurability_documents',
      title: 'Documentos de asegurabilidad (revisión documental)',
      layout: 'documentationInsurabilityDocumentsChecklist',
      fields: [],
    },
  ],
}

const schemaDocumentationFngDocuments: TemplateConfigSchema = {
  template_key: 'documentation-fng-documents',
  sections: [
    {
      key: 'documentation_fng_documents',
      title: 'Documentos FNG (asesor y revisión documental)',
      layout: 'documentationInsurabilityDocumentsChecklist',
      fields: [],
    },
  ],
}

const schemaCreditDecisionDocuments: TemplateConfigSchema = {
  template_key: 'credit-decision-documents',
  sections: [
    {
      key: 'credit_decision_documents',
      title: 'Decisiones que se archivan',
      layout: 'creditDecisionDocuments',
      fields: [],
    },
  ],
}

const schemaCreditDirectorApproverDocuments: TemplateConfigSchema = {
  template_key: 'credit-director-approver-documents',
  sections: [
    {
      key: 'credit_director_approver_documents',
      title: 'Documentos del ente aprobador (director de crédito)',
      layout: 'documentationInsurabilityDocumentsChecklist',
      fields: [],
    },
  ],
}

const TEMPLATE_CONFIG_SCHEMAS: Record<string, TemplateConfigSchema> = {
  'ganado-ceba': schemaGanadoCeba,
  'ganado-doble-proposito': schemaGanadoDobleProposito,
  'cerdos-cria': schemaCerdosCria,
  'cerdos-ceba': schemaCerdosCeba,
  'pollos-engorde': schemaPollosEngorde,
  'aves-ponedoras': schemaAvesPonedoras,
  'cultivo-permanente': schemaCultivoPermanente,
  'cultivo-ciclo-corto': schemaCultivoCicloCorto,
  'peces-tilapia': schemaPecesTilapia,
  'cana-panela': schemaCanaPanela,
  'servicios': schemaServicios,
  'plantilla-comercial': schemaPlantillaComercial,
  'transporte-carga': schemaTransporteCarga,
  'transporte-pasajeros': schemaTransportePasajeros,
  ing: schemaIngAnalisisScore,
  'auxiliary-documents': schemaAuxiliaryDocuments,
  'credit-decision-documents': schemaCreditDecisionDocuments,
  'documentation-insurability-documents': schemaDocumentationInsurabilityDocuments,
  'documentation-fng-documents': schemaDocumentationFngDocuments,
  'credit-director-approver-documents': schemaCreditDirectorApproverDocuments,
}

export function getTemplateConfigSchema(templateKey: string): TemplateConfigSchema | null {
  return TEMPLATE_CONFIG_SCHEMAS[templateKey] ?? null
}

/** Claves que no deben mostrarse en la configuración (son dinámicos, se calculan por radicación). */
export const EXCLUDED_CONFIG_KEYS: Record<string, string[]> = {}

/**
 * Claves que vienen del flat_data pero el asesor puede sobrescribirlas en radicación (no solo lectura).
 */
export const RADICACION_EDITABLE_CONFIG_KEYS: Record<string, string[]> = {
  'ganado-ceba': ['precio_compra_animal', 'precio_kg_animal', 'peso_kg_final'],
  'peces-tilapia': ['precio_venta_libra'],
  'transporte-carga': ['cantidad_viajes_semana'],
  'cerdos-cria': ['precio_cerdo_destetado'],
  'cerdos-ceba': ['precio_kg_pie'],
  /** Gastos del negocio + conceptos editables: captura del asesor en radicación, no valores de plantilla. */
  'plantilla-comercial': [
    'arriendo',
    'gastos_servicios',
    'gastos_imprevistos',
    'gastos_empleados',
    'gastos_operacionales_conceptos',
  ],
}

/** Claves de plantilla comercial que NUNCA deben venir de flat_data / parametrización. */
export const PLANTILLA_COMERCIAL_RADICACION_ONLY_KEYS = [
  'arriendo',
  'gastos_servicios',
  'gastos_imprevistos',
  'gastos_empleados',
  'gastos_operacionales_conceptos',
] as const

/** Devuelve las claves de campos que provienen de la configuración (valores estandarizados, etc.). */
export function getConfigFieldKeys(templateKey: string): string[] {
  const schema = getTemplateConfigSchema(templateKey)
  if (!schema) return []
  const keys: string[] = []
  for (const section of schema.sections) {
    if (section.layout === 'avesCostBreakdownTable') {
      keys.push(...getAvesCostBreakdownFieldKeys())
    } else if (section.layout === 'cultivoCicloCortoCostBreakdownTable') {
      keys.push(...getCicloCortoCostBreakdownFieldKeys())
    } else if (section.layout === 'cultivoPermanenteFinagroTable') {
      keys.push('finagro_ranges')
    } else if (section.layout === 'cultivoPermanenteReferencia') {
      keys.push('plantas_x_ha', 'anio_inicio_produccion', 'duracion_meses', 'descripcion')
    } else if (section.layout === 'auxiliaryDocumentsChecklist') {
      keys.push('itemsByActivity')
    } else if (section.layout === 'creditDecisionDocuments') {
      keys.push('items')
    } else if (section.layout === 'documentationInsurabilityDocumentsChecklist') {
      keys.push('items')
    } else if (section.excludeFromRadicacionReadonly) {
      continue
    } else {
      for (const field of section.fields) {
        keys.push(field.key)
      }
    }
  }
  return keys
}

/** Claves de plantilla que en radicación deben mostrarse como solo lectura (excluye las editables). */
export function getRadicacionReadOnlyConfigKeys(templateKey: string): string[] {
  const editable = new Set(RADICACION_EDITABLE_CONFIG_KEYS[templateKey] ?? [])
  return getConfigFieldKeys(templateKey).filter(k => !editable.has(k))
}

export function computeFormulaForConfig(
  formulaKey: string,
  configData: Record<string, unknown>,
): number | null {
  return computeFormula(formulaKey, configData)
}
