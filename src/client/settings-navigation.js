// 宿主 settings.notice owner props → controller 的导航桥；不读取 DOM，不创建 URL。
import * as React from 'react'

export function UsageSettingsNavigationBridge(props) {
  React.useEffect(() => {
    const { controller, openSettings } = props
    controller.setModelSettingsNavigator(openSettings)
    return () => controller.setModelSettingsNavigator(undefined)
  }, [props.controller, props.openSettings])
  return null
}
