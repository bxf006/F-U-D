// 主页和各工具的悬浮菜单共用这份清单，按数组顺序显示。
// 新工具至少填写 name、path 和 description。路径相对于汇总目录的 index.html。
window.toolCatalog = [
  {
    name: '电子膨胀阀初始开度',
    path: 'tools/eev/index.html',
    description: '查询制热、制冷时的初始开度和最小开度，查看制热曲面与制冷分段表。',
    tags: ['制热与制冷', '温差联动', '数据导出'],
    keywords: 'EEV 电子膨胀阀 最小开度 热力图 开度查询 三维曲面 阶梯曲面 阶梯图 环温分段 二维表 精简 区间 逐度 叠加截线 拐点 CSV P参数调试 P352 P353 P354 P355 P356',
    image: 'assets/valve.svg',
    icon: 'valve',
    color: 'teal'
  },
  {
    name: '压缩机频率上下限',
    path: 'tools/compressor/index.html',
    description: '按板换出水查询频率上下限，结合一次侧总供水计算初始启动频率。',
    tags: ['初始频率', '多模式对比', '二维频率表'],
    keywords: 'COMP compressor 频率上限 频率下限 启动频率 初始曲面 三维曲面 双水温 目标水温 停机温差 ΔTW_HP_OFF 电加热 压机运行 解耦水箱 静音限幅 制冷 制热 热水 Hz P参数 Quiet Boost Normal ECO 二维表 区间格式 极致精简 CSV 数据导出',
    image: 'assets/compressor.svg',
    icon: 'frequency',
    color: 'blue'
  }
];
