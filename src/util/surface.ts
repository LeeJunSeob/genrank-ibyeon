// AI 서비스 표기. 표기표(config.site.surfaceLabels)에 있으면 서비스 이름을, 없으면 API name을 쓴다.

export function surfaceLabel(modelId: string, apiName: string | undefined, labels: Record<string, string>): string {
  return labels[modelId] ?? apiName ?? modelId;
}

// 상세 화면용: 서비스 이름 뒤에 모델 이름을 괄호로 붙인다. 둘이 같으면 하나만 쓴다.
export function withModel(label: string, model: string): string {
  return model && model !== label ? `${label}(${model})` : label;
}
