import { useEffect } from 'react'
import { Handle, NodeResizer, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react'
import ReactMarkdown from 'react-markdown'
import { labels, ports, type CalcNode } from './graph'
import { NodeGlyph } from './NodeGlyph'

export function NodeCard({ data, selected, id }: NodeProps<CalcNode>) {
  const node = { id, data, type: 'calc', position: { x: 0, y: 0 } } satisfies CalcNode
  const inputs = ports(node)
  const updateNodeInternals = useUpdateNodeInternals()
  const inputNames = JSON.stringify(inputs)
  useEffect(() => { updateNodeInternals(id) }, [id, inputNames, updateNodeInternals])
  const isComment = data.kind === 'comment'
  const isFrame = data.kind === 'frame'
  const isAnnotation = isComment || isFrame
  const group = isAnnotation ? 'annotation' : ['constant', 'uniform', 'normal', 'exponential', 'histogram'].includes(data.kind)
    ? 'input' : ['output', 'loop', 'loop_value', 'state', 'iteration'].includes(data.kind) ? 'flow' : 'operation'
  return (
    <div className={`graph-node ${group} ${data.kind === 'output' ? 'output-node' : ''} ${isComment ? 'comment-node' : ''} ${isFrame ? 'frame-node' : ''} ${data.color ? `node-color-${data.color}` : ''} ${selected ? 'selected' : ''}`}
      title={data.kind === 'loop' ? 'Double-click to open the step graph.' : undefined}>
      {isAnnotation && <NodeResizer isVisible={selected && !data.readOnly}
        minWidth={isFrame ? 300 : 240} minHeight={isFrame ? 180 : 140}
        color="#b59643" handleStyle={{ width: 10, height: 10, borderRadius: 3 }} />}
      <div className="node-top">
        <span className="node-category"><span className="node-dot" />{labels[data.kind]}</span>
        <NodeGlyph kind={data.kind} />
      </div>
      <div className="node-title">{data.label}</div>
      {isComment
        ? <div className="comment-body nodrag">
            <ReactMarkdown>{String(data.params.markdown ?? '')}</ReactMarkdown>
          </div>
        : !isFrame && <>
            <div className="node-ports">
              {inputs.map((name, index) => (
                <div className="node-port" key={name}>
                  <Handle type="target" position={Position.Left} id={name} style={{ top: 72 + index * 24 }} />
                  {data.kind === 'if' && (name === 'then' || name === 'else') ? `${name} value` : name}
                </div>
              ))}
            </div>
            {data.kind === 'if' && <span className="node-output-label">selected value</span>}
            <Handle type="source" position={Position.Right} />
          </>}
    </div>
  )
}
