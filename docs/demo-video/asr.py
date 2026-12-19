import sherpa_onnx,soundfile as sf,sys,os
d=os.path.dirname(os.path.abspath(__file__))+'/models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/'
R=sherpa_onnx.OfflineRecognizer.from_transducer(d+'encoder.int8.onnx',d+'decoder.int8.onnx',d+'joiner.int8.onnx',d+'tokens.txt',num_threads=2,model_type='nemo_transducer')
def run(x,sr):
    s=R.create_stream();s.accept_waveform(sr,x);R.decode_stream(s);r=s.result
    w=[]
    for t,ts in zip(r.tokens,r.timestamps):
        if t.startswith(' ') or t.startswith('▁') or not w: w.append([t.strip(' ▁'),ts])
        else: w[-1][0]+=t
    return r.text,w
if __name__=='__main__':
    x,sr=sf.read(sys.argv[1],dtype='float32');t,w=run(x,sr);print(t);print(len(w),w[0],w[-1])
