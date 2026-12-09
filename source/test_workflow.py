"""Regression checks for the real queue, retries, persistence and broad MP4 input."""
from pathlib import Path
from dataclasses import replace
import hashlib,json,tempfile
from PIL import Image
from PySide6.QtCore import QSettings
from desktop_window import DesktopWindow
from medialite import ImportWorker
from engine import Compressor,ExportSettings
from test_desktop import DesktopHarness
import test_engine as codec_tests
import unittest


class VideoCoverageTests(unittest.TestCase):
    setUpClass = classmethod(lambda cls: codec_tests.CompressionTests.setUpClass.__func__(cls))
    tearDownClass = classmethod(lambda cls: codec_tests.CompressionTests.tearDownClass.__func__(cls))
    ff = staticmethod(codec_tests.CompressionTests.ff)
    assert_original_unchanged = codec_tests.CompressionTests.assert_original_unchanged


def test_video_formats(self):
    formats=[('mov','libx264','aac',[]),('avi','mpeg4','libmp3lame',[]),
             ('webm','libvpx-vp9','libopus',['-deadline','realtime']),
             ('wmv','wmv2','wmav2',[]),('ts','mpeg2video','mp2',[]),
             ('3gp','h263','aac',['-s','176x144','-ar','8000','-ac','1'])]
    for ext,video,audio,extra in formats:
        with self.subTest(format=ext):
            source=self.root/f'camera.{ext}'
            self.ff(['-i',str(self.video),'-c:v',video,'-c:a',audio,*extra,str(source)])
            original=hashlib.sha256(source.read_bytes()).hexdigest()
            result=Compressor().compress(source,self.out,'instagram')
            self.assertTrue(result.output,result.message)
            info=Compressor().probe(Path(result.output))
            self.assertEqual(Path(result.output).suffix,'.mp4')
            self.assertEqual(next(s for s in info['streams'] if s['codec_type']=='video')['codec_name'],'h264')
            self.assert_original_unchanged(source,original)


def test_original_resolution_fps_audio_subtitles_chapters(self):
    subtitle=self.root/'captions.srt';subtitle.write_text('1\n00:00:00,000 --> 00:00:00,800\nHello MediaPress\n',encoding='utf-8')
    chapters=self.root/'chapters.txt';chapters.write_text(';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=Opening\n',encoding='utf-8')
    source=self.root/'camera-two-audio.mkv'
    self.ff(['-i',str(self.video),'-i',str(subtitle),'-f','ffmetadata','-i',str(chapters),'-map','0:v','-map','0:a','-map','0:a','-map','1:s','-map_chapters','2','-c','copy','-c:s','srt',str(source)])
    result=Compressor().compress(source,self.out,'instagram');self.assertTrue(result.output,result.message)
    info=Compressor().probe(Path(result.output));streams=info['streams']
    self.assertEqual(sum(s['codec_type']=='audio' for s in streams),2)
    self.assertEqual(next(s for s in streams if s['codec_type']=='subtitle')['codec_name'],'mov_text')
    self.assertEqual(next(s for s in streams if s['codec_type']=='video')['avg_frame_rate'],'24/1')
    self.assertEqual(info['chapters'][0]['tags']['title'],'Opening')
    big=self.root/'4k-60fps.mov'
    self.ff(['-f','lavfi','-i','color=c=blue:size=3840x2160:rate=60:duration=0.2','-c:v','libx264','-preset','ultrafast',str(big)])
    result=Compressor().compress(big,self.out,'instagram');self.assertTrue(result.output,result.message)
    stream=Compressor().probe(Path(result.output))['streams'][0]
    self.assertEqual((stream['width'],stream['height']),(3840,2160));self.assertEqual(stream['avg_frame_rate'],'60/1')


VideoCoverageTests.test_video_formats=test_video_formats
VideoCoverageTests.test_original_resolution_fps_audio_subtitles_chapters=test_original_resolution_fps_audio_subtitles_chapters

def test_variable_frame_timing_and_raw_h264(self):
    source=self.root/'variable-fps.mp4'
    self.ff(['-f','lavfi','-i','testsrc2=size=160x120:rate=30:duration=1','-vf',"setpts=if(lt(N\\,15)\\,N/(30*TB)\\,(0.5+(N-15)/15)/TB)",'-fps_mode','vfr','-c:v','libx264',str(source)])
    result=Compressor().compress(source,self.out,'instagram');self.assertTrue(result.output,result.message)
    original=Compressor().probe(source)['streams'][0];output=Compressor().probe(Path(result.output))['streams'][0]
    self.assertEqual(original['nb_frames'],output['nb_frames'])
    raw=self.root/'raw.h264';self.ff(['-i',str(self.video),'-c:v','copy','-an','-f','h264',str(raw)])
    result=Compressor().compress(raw,self.out,'instagram');self.assertTrue(result.output,result.message)

VideoCoverageTests.test_variable_frame_timing_and_raw_h264=test_variable_frame_timing_and_raw_h264


class WorkflowTests(DesktopHarness):
    def test_large_image_decoder_limit_does_not_hang_import_or_export(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for name in ['known.png','content.unknown']:Image.new('RGB',(20,20),'blue').save(root/name,format='PNG')
            previous=Image.MAX_IMAGE_PIXELS
            try:
                # Exercise the real Pillow safety boundary with a small valid fixture.
                Image.MAX_IMAGE_PIXELS=100
                c=self.window.controller;c.add_paths([root]);self.wait(lambda:not c.importing,3)
                self.assertEqual(len(c.items),2);self.assertTrue(all(i['kind']=='image' for i in c.items))
                c.start();self.wait(lambda:not c.running)
                self.assertTrue(all(i['result'] for i in c.items),[i['error'] for i in c.items])
            finally:Image.MAX_IMAGE_PIXELS=previous

    def test_long_error_does_not_hide_queue_controls(self):
        items=[{'id':str(i),'name':'لقطة عربية طويلة Conference Camera.mp4','kind':'video','size':9000000,'status':'error' if i==0 else 'running','progress':40,'error':'invalid data found when processing input' if i==0 else '', 'url':''} for i in range(6)]
        snapshot=self.window.controller.snapshot();snapshot.update(items=items,selected='0',running=True,job={'running':True,'percent':20,'finished':1,'total':6,'name':items[1]['name'],'outputs':0,'failed':1,'errors':['broken'],'stopped':False})
        self.js('applyState('+json.dumps(snapshot)+')');self.window.resize(960,650)
        self.wait(lambda:self.js('$("fileList").clientHeight')>=216)
        self.assertGreaterEqual(self.js('$("fileDetails").clientHeight'),24)
        self.assertTrue(self.js('$("queueRunControls").getBoundingClientRect().bottom<=document.querySelector(".queue").getBoundingClientRect().bottom'))
        self.js('$("fileDetails").firstElementChild.open=true')
        self.assertTrue(self.js('$("queueRunControls").getBoundingClientRect().bottom<=document.querySelector(".queue").getBoundingClientRect().bottom'))

    def test_empty_start_and_large_followable_queue_at_small_window(self):
        self.assertTrue(self.js('$("startBtn").disabled'))
        self.assertTrue(self.js('displayItem()===null'))
        items=[{'id':str(i),'name':f'مؤتمر طويل English Camera {i}.mp4','kind':'video','size':9000000,'status':'idle','progress':0,'error':'','url':''} for i in range(1200)]
        snapshot=self.window.controller.snapshot();snapshot.update(items=items,selected='0',running=True)
        self.js('applyState('+json.dumps(snapshot)+')')
        for width,height in [(1366,768),(1100,720),(960,650)]:
            self.window.resize(width,height)
            self.wait(lambda:self.js('$("fileList").clientHeight')>=216)
            self.assertFalse(self.js('document.documentElement.scrollWidth>innerWidth'))
        self.js('receive(JSON.stringify({type:"item",item:{...queue[900],status:"running",progress:33}}))')
        self.wait(lambda:self.js('Boolean(document.querySelector("[data-progress=\\"900\\"]"))'))
        self.assertGreater(self.js('$("fileList").scrollTop'),0)
        self.assertFalse(self.js('document.querySelector("[data-item=\\"900\\"]").disabled'))
        self.js('receive(JSON.stringify({type:"progress",id:"900",percent:48,job:{running:true,percent:21,finished:3,total:10,name:"camera",outputs:2,failed:1,errors:[],stopped:false}}))')
        self.assertEqual(self.js('document.querySelector("[data-progress=\\"900\\"]").value'),48)
        self.assertFalse(self.js('$("runDialog").open'))
        self.js('$("queueExpand").click()')
        self.assertGreater(self.js('$("fileList").clientHeight'),300)
        self.js('$("queueExpand").click()')
        self.assertLess(self.js('$("fileList").querySelectorAll(".file-row").length'),20)

    def test_retry_only_failed_keeps_success_and_new_start_does_not_duplicate(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);good=root/'good.bmp';bad=root/'bad.mov'
            Image.new('RGB',(128,96),'green').save(good);bad.write_bytes(b'broken')
            c=self.window.controller;c.add_paths([good,bad]);self.wait(lambda:not c.importing)
            c.start();self.wait(lambda:not c.running)
            successful=c.items[0]['result']['path'];digest=hashlib.sha256(Path(successful).read_bytes()).hexdigest()
            bad.write_bytes((Path(__file__).parent/'assets/ui/demo.mp4').read_bytes())
            c.start(retry=True);self.wait(lambda:not c.running)
            self.assertEqual(len(c.batch),1);self.assertTrue(c.items[1]['result'],c.items[1]['error'])
            self.assertEqual(c.items[0]['result']['path'],successful)
            self.assertEqual(hashlib.sha256(Path(successful).read_bytes()).hexdigest(),digest)
            before=list(root.glob('*_compressed*'));c.start();self.assertFalse(c.running)
            self.assertEqual(list(root.glob('*_compressed*')),before)
            self.assertEqual(len(c.results),2)

    def test_settings_destination_persist_and_invalid_preferences_recover(self):
        c=self.window.controller;c.settings=replace(c.settings,video_quality=67,video_profile='compact');c.auto_output=False;c.custom_output=Path(self.preference_dir.name);c.save_preferences()
        second=DesktopWindow(preferences=self.preferences)
        self.assertEqual(second.controller.settings.video_quality,67);self.assertFalse(second.controller.auto_output)
        self.assertEqual(second.controller.custom_output,c.custom_output)
        second.force_close=True;second.close()
        self.preferences.setValue('exportSettings','broken JSON')
        third=DesktopWindow(preferences=self.preferences);self.assertEqual(third.controller.settings,ExportSettings())
        third.force_close=True;third.close()

    def test_folder_import_detects_unknown_contents_and_has_no_5000_cutoff(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'camera.unknown').write_bytes((Path(__file__).parent/'assets/ui/demo.mp4').read_bytes())
            Image.new('RGB',(10,10),'green').save(root/'photo.unknown',format='PNG')
            (root/'notes.txt').write_text('not media')
            c=self.window.controller;c.add_paths([root]);self.wait(lambda:not c.importing)
            self.assertEqual(len(c.items),2)
            self.assertEqual({i['kind'] for i in c.items},{'image','video'})
            collected=[];worker=ImportWorker([root/'camera.unknown']*5007);worker.collected.connect(lambda paths,ignored:collected.append(paths));worker.run()
            self.assertEqual(len(collected[0]),5007)

    def test_file_progress_never_moves_back_on_encoding_retries(self):
        c=self.window.controller
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/'photo.bmp';Image.new('RGB',(80,60),'green').save(source)
            item=c._new_item(source);c.items=[item];c.by_id={item['id']:item};c.batch=[item];c.running=True;c.file_fraction=0
            c.job={'percent':0,'total':1,'finished':0,'name':'test','errors':[],'outputs':0,'stopped':False}
            c._progress(0,.7);c.last_progress=0;c._progress(0,.3)
            self.assertEqual(item['progress'],70);c.running=False

    def test_real_cancellation_preserves_completed_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);photo=root/'first.bmp';Image.new('RGB',(120,80),'green').save(photo)
            video=root/'second.mkv'
            codec_tests.CompressionTests.ff(['-f','lavfi','-i','testsrc2=size=1280x720:rate=60:duration=4','-c:v','libx264','-preset','ultrafast',str(video)])
            c=self.window.controller;c.add_paths([photo,video]);self.wait(lambda:not c.importing)
            c.start();self.wait(lambda:c.items[1]['status']=='running')
            saved=c.items[0]['result']['path'];digest=hashlib.sha256(Path(saved).read_bytes()).hexdigest()
            c.stop();self.wait(lambda:not c.running)
            self.assertEqual(c.items[1]['status'],'cancelled')
            self.assertEqual(hashlib.sha256(Path(saved).read_bytes()).hexdigest(),digest)
            self.assertFalse(list(root.glob('.medialite-*')))
